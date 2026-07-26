"""Resolve an inbound WhatsApp phone number to a conversation.

Baileys only ever gives the worker a phone number, never a
conversation_id (see InboundEnvelope in the worker) - so agent_runner
maps (tenant_id, phone_number) to a conversation here, creating the
customer and the conversation on first contact. This is the inbound
half of the loop that was left unimplemented in Phase 1: without it,
every inbound message crashed the handler on a missing conversation_id.

All queries assume the caller already holds `tenant_scope(conn,
tenant_id)` (RLS), matching how process_message wraps its inserts.
"""
from __future__ import annotations

import psycopg


def resolve_conversation(conn: psycopg.Connection, tenant_id: str, from_phone_number: str) -> str:
    """Get-or-create the conversation for an inbound phone number, returning
    its id. Idempotent: the customer is unique on (tenant_id, phone_number)
    and an existing customer reuses their most recent conversation.
    """
    # New contacts have no saved name yet; seed display_name with the number
    # so the Inbox shows something (WhatsApp does the same until you save the
    # contact). ON CONFLICT keeps any existing name - the no-op update on
    # phone_number is only there so RETURNING yields the id on conflict too.
    customer_id = conn.execute(
        "INSERT INTO customers (tenant_id, phone_number, display_name) VALUES (%s, %s, %s) "
        "ON CONFLICT (tenant_id, phone_number) DO UPDATE SET phone_number = EXCLUDED.phone_number "
        "RETURNING id",
        (tenant_id, from_phone_number, from_phone_number),
    ).fetchone()[0]

    existing = conn.execute(
        "SELECT id FROM conversations WHERE tenant_id = %s AND customer_id = %s "
        "ORDER BY last_message_at DESC NULLS LAST, created_at DESC LIMIT 1",
        (tenant_id, customer_id),
    ).fetchone()
    if existing is not None:
        return str(existing[0])

    # First conversation for this customer: start it in the tenant's default
    # language (the LanguageGate may move it on the first message).
    default_language = conn.execute(
        "SELECT default_language FROM tenants WHERE id = %s", (tenant_id,)
    ).fetchone()[0]
    conversation_id = conn.execute(
        "INSERT INTO conversations (tenant_id, customer_id, active_language) VALUES (%s, %s, %s) RETURNING id",
        (tenant_id, customer_id, default_language),
    ).fetchone()[0]
    return str(conversation_id)
