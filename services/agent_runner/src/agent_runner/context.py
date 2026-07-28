"""Shared conversation context loading: tenant profile, services,
flow state, customer sheet, and the assembled system prompt blocks
(SPEC.md section 7.2). Used by both the main inbound-message handler
and the draft-action consumer - anything that needs to call the
Bedrock tool loop, the confirmation trigger, or the draft engine needs
exactly this same context, so it is built once here rather than
duplicated per caller.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import psycopg
from shared.address import format_address_line
from shared.db import tenant_scope
from shared.language import LanguageGate

from .prompt import CustomerSheet, FlowState, ProviderProfile, ServiceSummary, assemble_system_blocks


@dataclass
class ConversationContext:
    customer_id: str
    active_language: str
    ai_status: str
    ai_globally_paused: bool
    languages: list[str]
    default_language: str
    system_blocks: list[dict[str, Any]]


def load_conversation_context(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, inbound_text: str | None = None
) -> ConversationContext | None:
    """Loads everything needed to call the agent for this conversation.

    If `inbound_text` is given, runs the section 2.3.2 active_language
    transition check against it first (a new customer message may move
    it); the assembled system_blocks always reflect whichever
    active_language is current by the time this returns. Pass None
    when there is no new customer text to check (e.g. a provider-driven
    draft action) - the conversation's stored active_language is used
    as-is.
    """
    with tenant_scope(conn, tenant_id):
        conv_row = conn.execute(
            "SELECT customer_id, active_language, ai_status, current_step, completed_steps, "
            "captured_data, summary FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()
        if conv_row is None:
            return None
        (customer_id, active_language, ai_status, current_step, completed_steps, captured_data, summary) = conv_row

        tenant_row = conn.execute(
            "SELECT business_name, owner_name, ai_personality, languages, default_language, ai_globally_paused, "
            "address_visibility, addr_street, addr_zip, addr_city, addr_access_txt "
            "FROM tenants WHERE id = %s",
            (tenant_id,),
        ).fetchone()
        (
            business_name,
            owner_name,
            ai_personality,
            languages,
            default_language,
            ai_globally_paused,
            address_visibility,
            addr_street,
            addr_zip,
            addr_city,
            addr_access_txt,
        ) = tenant_row
        business_address = format_address_line(addr_street, addr_zip, addr_city) or None
        access_info = addr_access_txt

        if inbound_text is not None:
            gate = LanguageGate(whitelist=languages, default_language=default_language)
            new_active_language = gate.next_active_language(active_language, inbound_text)
            if new_active_language != active_language:
                conn.execute(
                    "UPDATE conversations SET active_language = %s WHERE tenant_id = %s AND id = %s",
                    (new_active_language, tenant_id, conversation_id),
                )
                active_language = new_active_language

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

    provider = ProviderProfile(
        business_name=business_name,
        owner_name=owner_name,
        tone_instructions=_render_personality(ai_personality),
        languages=languages,
        default_language=default_language,
        address_visibility=address_visibility,
        business_address=business_address,
        access_info=access_info,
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

    return ConversationContext(
        customer_id=str(customer_id),
        active_language=active_language,
        ai_status=ai_status,
        ai_globally_paused=bool(ai_globally_paused),
        languages=languages,
        default_language=default_language,
        system_blocks=system_blocks,
    )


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
