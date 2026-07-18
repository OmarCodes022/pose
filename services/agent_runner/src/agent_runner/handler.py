"""Lambda entrypoint for agent-runner (SPEC.md section 11.2, section 7).

Wires together burst collection, prompt assembly, the Bedrock tool
loop, the outbound language gate, and dispatch into the full
per-message flow. `handler()` is the real Lambda entrypoint (builds
real Bedrock/SQS clients); `process_message()` is the testable core -
everything but the AWS client construction.
"""
from __future__ import annotations

import json
import logging
import os
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import boto3
import psycopg
from shared import config
from shared.db import get_connection, tenant_scope
from shared.language import LanguageGate

from .bedrock_client import AnthropicFallback, ConverseClient
from .burst import collect_unprocessed_messages, is_latest_unprocessed_message, last_agent_reply_at
from .confirmation import handle_confirmation_trigger
from .executor import TOOL_SPECS, Executor
from .outbound_gate import validate_outbound, write_language_gate_draft
from .prompt import CustomerSheet, FlowState, ProviderProfile, ServiceSummary, assemble_system_blocks

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

OutboundSender = Callable[[str, str, str], None]  # (tenant_id, conversation_id, text) -> None
NotifSender = Callable[[str, str, dict[str, Any]], None]  # (tenant_id, event, payload) -> None


@dataclass
class HandlerDeps:
    conn: psycopg.Connection
    converse_client: ConverseClient
    classification_client: ConverseClient
    outbound_sender: OutboundSender
    notif_sender: NotifSender


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    with get_connection() as conn:
        deps = HandlerDeps(
            conn=conn,
            converse_client=_build_converse_client(),
            classification_client=_build_classification_client(),
            outbound_sender=_sqs_outbound_sender(),
            notif_sender=_sqs_notif_sender(),
        )
        results = [process_message(json.loads(record["body"]), deps) for record in event.get("Records", [])]
    return {"statusCode": 200, "results": results}


def process_message(message: dict[str, Any], deps: HandlerDeps) -> dict[str, Any]:
    conn = deps.conn
    tenant_id = message["tenant_id"]
    conversation_id = message["conversation_id"]
    content = message["content"]
    sent_at = datetime.fromisoformat(message["sent_at"])

    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, 'customer', 'text', %s, %s) ON CONFLICT DO NOTHING",
            (tenant_id, conversation_id, message.get("wa_message_id"), content, sent_at),
        )

        if not is_latest_unprocessed_message(conn, tenant_id, conversation_id, sent_at):
            return {"status": "skipped_burst"}

        conv_row = conn.execute(
            "SELECT customer_id, active_language, ai_status, current_step, completed_steps, "
            "captured_data, summary FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()
        if conv_row is None:
            return {"status": "unknown_conversation"}
        (customer_id, active_language, ai_status, current_step, completed_steps, captured_data, summary) = conv_row

        if ai_status != "auto":
            return {"status": "skipped_not_auto"}

        since = last_agent_reply_at(conn, tenant_id, conversation_id)
        batch = collect_unprocessed_messages(conn, tenant_id, conversation_id, since)
        batch_text = "\n".join(m["content"] for m in batch if m["content"])

        tenant_row = conn.execute(
            "SELECT business_name, owner_name, ai_personality, languages, default_language "
            "FROM tenants WHERE id = %s",
            (tenant_id,),
        ).fetchone()
        (business_name, owner_name, ai_personality, languages, default_language) = tenant_row

        services_rows = conn.execute(
            "SELECT labels, duration_min, price_min, price_max FROM services "
            "WHERE tenant_id = %s AND active = true ORDER BY sort_order NULLS LAST",
            (tenant_id,),
        ).fetchall()
        flow_rows = conn.execute(
            'SELECT key, goal, required, data_captured FROM flow_steps '
            'WHERE tenant_id = %s AND enabled = true ORDER BY "order"',
            (tenant_id,),
        ).fetchall()
        customer_row = conn.execute(
            "SELECT display_name, first_name, notes, tags, no_show_count, visit_count, vip_note, blocked "
            "FROM customers WHERE tenant_id = %s AND id = %s",
            (tenant_id, customer_id),
        ).fetchone()

    gate = LanguageGate(whitelist=languages, default_language=default_language)
    new_active_language = gate.next_active_language(active_language, batch_text)
    if new_active_language != active_language:
        with tenant_scope(conn, tenant_id):
            conn.execute(
                "UPDATE conversations SET active_language = %s WHERE tenant_id = %s AND id = %s",
                (new_active_language, tenant_id, conversation_id),
            )
        active_language = new_active_language

    provider = ProviderProfile(
        business_name=business_name,
        owner_name=owner_name,
        tone_instructions=_render_personality(ai_personality),
        languages=languages,
        default_language=default_language,
    )
    services = ServiceSummary(
        services_text=_render_services(services_rows, active_language),
        horaires_text="see check_availability for live slots",
    )
    missing_required = [
        key
        for key, _goal, required, _data_captured in flow_rows
        if required and key not in (completed_steps or []) and key != "confirmation_notice"
    ]
    flow = FlowState(
        flow_definition_text=_render_flow_definition(flow_rows),
        current_step=current_step,
        captured_data=captured_data or {},
        missing_required=missing_required,
    )
    (display_name, first_name, notes, tags, no_show_count, visit_count, vip_note, blocked) = customer_row
    customer = CustomerSheet(
        name=display_name or first_name,
        notes=notes,
        tags=tags or [],
        booking_highlights=f"{visit_count} visites",
        no_show_count=no_show_count,
        vip_note=vip_note,
        blocked=bool(blocked),
    )

    system_blocks = assemble_system_blocks(provider, services, flow, customer, active_language, summary)

    with tenant_scope(conn, tenant_id):
        trigger_result = handle_confirmation_trigger(
            conn,
            deps.classification_client,
            deps.converse_client,
            tenant_id,
            conversation_id,
            customer_id,
            batch_text,
            system_blocks,
            active_language,
        )
    if trigger_result.triggered:
        deps.notif_sender(
            tenant_id,
            "confirmation_approval_ready",
            {"conversation_id": conversation_id, "draft_id": trigger_result.draft_id},
        )
        return {"status": "confirmation_pending_approval", "draft_id": trigger_result.draft_id}

    conversation_messages = [{"role": "user", "content": [{"text": batch_text}]}]
    executor = Executor(conn, tenant_id, conversation_id, customer_id, active_language)

    result = deps.converse_client.call_with_tools(system_blocks, conversation_messages, executor)
    gate_result = validate_outbound(
        deps.converse_client, gate, system_blocks, conversation_messages, executor, active_language, result.text
    )

    with tenant_scope(conn, tenant_id):
        if gate_result.escalated:
            draft_id = write_language_gate_draft(conn, tenant_id, conversation_id, result.text)
            return {"status": "escalated_language_gate", "draft_id": draft_id}

        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, language, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'agent', 'text', %s, %s, now())",
            (tenant_id, conversation_id, gate_result.text, active_language),
        )

    deps.outbound_sender(tenant_id, conversation_id, gate_result.text)
    return {"status": "sent", "text": gate_result.text}


def _build_converse_client() -> ConverseClient:
    model_id = config.get_bedrock_model_id()
    fallback = None
    try:
        fallback = AnthropicFallback(api_key=config.get_anthropic_api_key(), model_id=model_id)
    except Exception:  # noqa: BLE001 - fallback is best-effort; missing config must not break the primary path
        logger.warning("anthropic_fallback_unavailable")
    return ConverseClient(model_id, TOOL_SPECS, anthropic_fallback=fallback)


def _build_classification_client() -> ConverseClient:
    # No tools, no fallback: this is a cheap one-word classification call
    # (section 7.1), not the main conversation - if it is unavailable the
    # confirmation trigger simply cannot fire, which is a safe failure mode.
    return ConverseClient(config.get_bedrock_haiku_model_id(), tool_specs=[])


def _sqs_outbound_sender() -> OutboundSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["OUTBOUND_QUEUE_URL"]

    def send(tenant_id: str, conversation_id: str, text: str) -> None:
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps({"tenant_id": tenant_id, "conversation_id": conversation_id, "text": text}),
            MessageGroupId=conversation_id,
        )

    return send


def _sqs_notif_sender() -> NotifSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["NOTIF_QUEUE_URL"]

    def send(tenant_id: str, event: str, payload: dict[str, Any]) -> None:
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps({"tenant_id": tenant_id, "event": event, "payload": payload}),
        )

    return send


def _render_personality(ai_personality: dict[str, Any] | None) -> str | None:
    if not ai_personality:
        return None
    return ", ".join(f"{key}: {value}" for key, value in ai_personality.items())


def _render_services(rows: list[tuple[Any, ...]], active_language: str) -> str:
    lines = []
    for labels, duration_min, price_min, price_max in rows:
        label = (labels or {}).get(active_language) or next(iter((labels or {}).values()), {})
        price = f"{price_min}" if price_min == price_max else f"{price_min}-{price_max}"
        lines.append(f"- {label.get('name')} ({duration_min}min, {price} EUR)")
    return "\n".join(lines) or "no active services"


def _render_flow_definition(rows: list[tuple[Any, ...]]) -> str:
    lines = [f"- {key}: {goal or ''} (required={required})" for key, goal, required, _data in rows]
    return "\n".join(lines) or "no flow defined"
