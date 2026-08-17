"""Lambda entrypoint for agent-runner (SPEC.md section 11.2, section 7).

Wires together burst collection, prompt assembly, the Bedrock tool
loop, the outbound language gate, and dispatch into the full
per-message flow. `handler()` is the real Lambda entrypoint (builds
real Bedrock/SQS clients); `process_message()` is the testable core -
everything but the AWS client construction.

This function also consumes the draft-actions queue (SPEC.md section
6) and the send-result queue (section 10.2 edit/delete own sent
messages): one Lambda, three SQS event sources, routed in handler() by
which queue a record came from - agent-runner is the only place with
Bedrock permission, so it is the only place any of these can be
processed (section 11.5), and the only place with write access to the
messages table for anything the Baileys worker itself is not allowed
to touch directly.
"""
from __future__ import annotations

import json
import logging
import os
import uuid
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
from .context import load_conversation_context
from .draft_actions import process_draft_action
from .executor import TOOL_SPECS, Executor
from .history import load_conversation_history
from .inbound import resolve_conversation, update_customer_identity
from .inbound_events import (
    capture_inbound_reaction,
    clear_conversation_unread,
    record_missed_call,
    record_owner_sent_message,
)
from .outbound_gate import validate_outbound, write_language_gate_draft

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

# (tenant_id, conversation_id, message_id, text) -> None
OutboundSender = Callable[[str, str, str, str], None]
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
        results = [_process_record(record, deps) for record in event.get("Records", [])]
    return {"statusCode": 200, "results": results}


def _process_record(record: dict[str, Any], deps: HandlerDeps) -> dict[str, Any]:
    body = json.loads(record["body"])
    source_arn = record.get("eventSourceARN", "")
    if "draft-actions" in source_arn:
        return process_draft_action(deps.conn, deps.converse_client, body, deps.outbound_sender)
    if "send-result" in source_arn:
        return process_send_result(deps.conn, body)
    return process_message(body, deps)


def process_send_result(conn: psycopg.Connection, message: dict[str, Any]) -> dict[str, Any]:
    """Consumes the send-result queue, which now carries two envelope
    shapes (SPEC.md section 10.2, B1 messaging extras). The worker cannot
    touch the messages table directly (section 8.2), so both land here:

    - id assignment `{message_id, wa_message_id}`: records the WhatsApp id
      for a message this side already sent, needed later to edit/delete it.
    - delivery status `{wa_message_id, status}` (no message_id): the ✓/✓✓
      tick learned from Baileys `messages.update`, keyed by wa_message_id.

    They are distinguished by the presence of `status`, matching how the
    worker's SendResultQueueEnvelope union is decoded.
    """
    tenant_id = message["tenant_id"]

    if "status" in message:
        wa_message_id = message["wa_message_id"]
        status = message["status"]
        with tenant_scope(conn, tenant_id):
            conn.execute(
                "UPDATE messages SET status = %s WHERE tenant_id = %s AND wa_message_id = %s",
                (status, tenant_id, wa_message_id),
            )
        return {"status": "delivery_status_recorded", "wa_message_id": wa_message_id, "delivery_status": status}

    message_id = message["message_id"]
    wa_message_id = message["wa_message_id"]
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "UPDATE messages SET wa_message_id = %s WHERE tenant_id = %s AND id = %s",
            (wa_message_id, tenant_id, message_id),
        )
    return {"status": "wa_message_id_recorded", "message_id": message_id}


def process_message(message: dict[str, Any], deps: HandlerDeps) -> dict[str, Any]:
    conn = deps.conn
    tenant_id = message["tenant_id"]

    # Phone -> app read sync: the owner read this chat on their OWN WhatsApp,
    # synced to the linked worker (chats.update, unreadCount 0). It is a state
    # update, not a message - the worker already resolved the conversation, so
    # just clear its unread badge. No AI, no outbound read receipt (the phone
    # already read it - one way), idempotent. Checked FIRST because this envelope
    # carries no from_phone_number/kind the rest of the flow assumes.
    if message.get("type") == "read_sync":
        with tenant_scope(conn, tenant_id):
            result = clear_conversation_unread(conn, tenant_id, message)
        if result.get("cleared"):
            deps.notif_sender(tenant_id, "message_updated", {"conversation_id": result["conversation_id"]})
        return result

    kind = message.get("kind", "text")

    # Non-text inbound events (B1 messaging extras) never run the AI loop:
    # a reaction just annotates an existing bubble, a missed call is a
    # system marker row. Both come in on the same inbound queue.
    if kind == "reaction":
        with tenant_scope(conn, tenant_id):
            result = capture_inbound_reaction(conn, tenant_id, message)
        if result.get("conversation_id"):
            deps.notif_sender(tenant_id, "message_updated", {"conversation_id": result["conversation_id"]})
        return result
    if kind == "system":
        with tenant_scope(conn, tenant_id):
            result = record_missed_call(conn, tenant_id, message)
        if result.get("inserted"):
            deps.notif_sender(tenant_id, "message_created", {"conversation_id": result["conversation_id"]})
        return result

    # Owner-sent (from_me): the owner messaged the customer from their own
    # WhatsApp app. Record it as author='provider' and stop - it is the owner
    # talking, not a customer, so the burst/agent loop must NOT run. Guarded
    # against posé's own fromMe echoes inside record_owner_sent_message.
    if message.get("from_me"):
        with tenant_scope(conn, tenant_id):
            result = record_owner_sent_message(conn, tenant_id, message)
        if result.get("inserted"):
            deps.notif_sender(tenant_id, "message_created", {"conversation_id": result["conversation_id"]})
        return result

    from_phone_number = message["from_phone_number"]
    content = message["content"]
    media_s3_key = message.get("media_s3_key")
    # Inbox media preview (issue #10): a voice note's duration and a document's
    # file name, captured by the worker; NULL for text and for the media kind
    # that does not carry them.
    media_duration_sec = message.get("media_duration_sec")
    media_filename = message.get("media_filename")
    # Reply/quote (B1): when the customer's message quotes another, the worker
    # forwards the quoted message's wa id (contextInfo.stanzaId). Persist it so
    # the app resolves it to the quoted bubble and renders the reply preview.
    quoted_wa_message_id = message.get("quoted_wa_message_id")
    sent_at = datetime.fromisoformat(message["sent_at"])

    with tenant_scope(conn, tenant_id):
        # Baileys only sends a phone number; map it to a conversation,
        # creating the customer + conversation on first contact.
        conversation_id = resolve_conversation(conn, tenant_id, from_phone_number)
        # Refresh the WhatsApp avatar + name signals the worker captured for this
        # contact (push name, the owner's saved contact name, profile photo URL).
        # A blank/absent field never overwrites a stored one (COALESCE).
        update_customer_identity(
            conn,
            tenant_id,
            from_phone_number,
            wa_name=message.get("push_name"),
            contact_name=message.get("contact_name"),
            photo_url=message.get("photo_url"),
        )
        inserted = conn.execute(
            "INSERT INTO messages "
            "(id, tenant_id, conversation_id, wa_message_id, author, kind, content, media_s3_key, "
            "media_duration_sec, media_filename, quoted_wa_message_id, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, 'customer', %s, %s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
            (tenant_id, conversation_id, message.get("wa_message_id"), kind, content, media_s3_key,
             media_duration_sec, media_filename, quoted_wa_message_id, sent_at),
        )
        # ON CONFLICT DO NOTHING means a duplicate queue delivery of the
        # same wa_message_id inserts nothing - only bump recency/unread and
        # notify live viewers once, on the delivery that created the row.
        if inserted.rowcount > 0:
            conn.execute(
                # GREATEST ignores NULL and never moves recency backwards on an
                # out-of-order (older) delivery.
                "UPDATE conversations SET last_message_at = GREATEST(last_message_at, %s), "
                "unread_count = unread_count + 1 WHERE tenant_id = %s AND id = %s",
                (sent_at, tenant_id, conversation_id),
            )
            deps.notif_sender(tenant_id, "message_created", {"conversation_id": conversation_id})

        if not is_latest_unprocessed_message(conn, tenant_id, conversation_id, sent_at):
            return {"status": "skipped_burst"}

        since = last_agent_reply_at(conn, tenant_id, conversation_id)
        batch = collect_unprocessed_messages(conn, tenant_id, conversation_id, since)
        batch_text = "\n".join(m["content"] for m in batch if m["content"])
        # Full transcript (it already includes the batch inserted above):
        # without it the model has no memory of its own previous replies
        # and re-greets/re-proposes on every turn.
        history = load_conversation_history(conn, tenant_id, conversation_id)

    ctx = load_conversation_context(conn, tenant_id, conversation_id, inbound_text=batch_text)
    if ctx is None:
        return {"status": "unknown_conversation"}
    if ctx.ai_globally_paused:
        return {"status": "skipped_globally_paused"}
    if ctx.ai_status != "auto":
        return {"status": "skipped_not_auto"}

    customer_id = ctx.customer_id
    active_language = ctx.active_language
    system_blocks = ctx.system_blocks
    gate = LanguageGate(whitelist=ctx.languages, default_language=ctx.default_language)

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

    # Fall back to the bare batch if history came out empty (e.g. every
    # row was empty text) - the converse API needs at least one user turn.
    conversation_messages = history or [{"role": "user", "content": [{"text": batch_text}]}]
    executor = Executor(conn, tenant_id, conversation_id, customer_id, active_language)

    result = deps.converse_client.call_with_tools(system_blocks, conversation_messages, executor)
    gate_result = validate_outbound(
        deps.converse_client, gate, system_blocks, conversation_messages, executor, active_language, result.text
    )

    message_id = str(uuid.uuid4())
    with tenant_scope(conn, tenant_id):
        if gate_result.escalated:
            draft_id = write_language_gate_draft(conn, tenant_id, conversation_id, result.text)
            return {"status": "escalated_language_gate", "draft_id": draft_id}

        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, language, sent_at) "
            "VALUES (%s, %s, %s, 'agent', 'text', %s, %s, now())",
            (message_id, tenant_id, conversation_id, gate_result.text, active_language),
        )

    deps.notif_sender(tenant_id, "message_created", {"conversation_id": conversation_id})
    deps.outbound_sender(tenant_id, conversation_id, message_id, gate_result.text)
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

    def send(tenant_id: str, conversation_id: str, message_id: str, text: str) -> None:
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps(
                {
                    "action": "send",
                    "tenant_id": tenant_id,
                    "conversation_id": conversation_id,
                    "message_id": message_id,
                    # The worker's SendOutboundEnvelope requires kind, and
                    # BaileysTransport.sendMessage throws on a missing kind
                    # BEFORE calling socket.sendMessage - so without this every
                    # AI reply was dropped (never delivered). AI replies are
                    # always text (see the messages INSERT above). The manual
                    # send path (conversation_actions.py) already sends kind.
                    "kind": "text",
                    "text": text,
                }
            ),
            MessageGroupId=conversation_id,
            MessageDeduplicationId=message_id,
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
