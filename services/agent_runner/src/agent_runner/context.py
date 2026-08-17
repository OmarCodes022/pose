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
from .tools import first_incomplete_step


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
        (customer_id, active_language, ai_status, _stored_current_step, completed_steps, captured_data, summary) = conv_row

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
            'SELECT key, goal, required, data_captured, instructions FROM flow_steps '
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
    completed = list(completed_steps or [])
    missing_required = [
        key
        for key, _goal, required, _data_captured, _instructions in flow_rows
        if required and key not in completed and key != "confirmation_notice"
    ]
    # The step the conversation is ON is always derived from the flow
    # definition + what is complete, never trusted from the stored column
    # (which can lag or carry the old "last captured step" semantics).
    derived_current = first_incomplete_step([row[0] for row in flow_rows], completed)
    flow = FlowState(
        flow_definition_text=_render_flow_definition(flow_rows, completed, derived_current, active_language),
        current_step=derived_current,
        captured_data=captured_data or {},
        missing_required=missing_required,
        completed_steps=completed,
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


def _render_flow_definition(
    rows: list[tuple[Any, ...]],
    completed_steps: list[str],
    current_step: str | None,
    active_language: str,
) -> str:
    """Numbered step list with live status markers plus the owner's goal
    and per-language instructions - the full configured flow, not just
    the step keys."""
    lines = []
    for index, (key, goal, required, data_captured, instructions) in enumerate(rows, start=1):
        if key in completed_steps:
            status = "DONE"
        elif key == current_step:
            status = "CURRENT"
        else:
            status = "pending"
        line = f"{index}. {key} [{status}] ({'required' if required else 'optional'})"
        if goal:
            line += f" - goal: {goal}"
        instruction = _instruction_text(instructions, active_language)
        if instruction:
            line += f" - instructions: {instruction}"
        if data_captured:
            line += f" - captures: {', '.join(data_captured)}"
        lines.append(line)
    return "\n".join(lines) or "no flow defined"


def _instruction_text(instructions: Any, active_language: str) -> str | None:
    """instructions is per-language jsonb by convention, but the API
    accepts arbitrary JSON - tolerate a plain string too."""
    if isinstance(instructions, str):
        return instructions or None
    if isinstance(instructions, dict):
        return instructions.get(active_language) or next(iter(instructions.values()), None)
    return None
