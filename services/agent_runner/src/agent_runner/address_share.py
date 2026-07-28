"""Address auto-share on confirmation (migration 0013, address privacy).

When a confirmation-approval draft is sent (i.e. the provider approved a
booking), a 'private' tenant's business_address + access_info are pushed
to the customer as a follow-up outbound message, right after the approved
confirmation reply. 'public' tenants never auto-send here: their address
already lives in the AI's context (prompt.py) to share conversationally.
"""
from __future__ import annotations

import uuid
from collections.abc import Callable

import psycopg
from shared.address import format_address_line

# (tenant_id, conversation_id, message_id, text) -> None. Same shape and
# same outbound queue every AI reply uses (handler.OutboundSender), so the
# address follow-up rides the exact existing send path to the customer.
OutboundSender = Callable[[str, str, str, str], None]


def send_address_followup_if_private(
    conn: psycopg.Connection,
    outbound_sender: OutboundSender,
    tenant_id: str,
    draft_id: str,
) -> str | None:
    """If `draft_id` is a just-sent confirmation-approval draft whose
    tenant is in 'private' address mode with an address set, send the
    address (+ access_info) to the customer as a follow-up and return the
    new message id. Sends nothing (returns None) otherwise: a non-approval
    draft, a 'public' tenant, or no address configured.

    Runs inside the tenant_scope the caller already holds for the send.
    """
    draft_row = conn.execute(
        "SELECT conversation_id, path_chosen FROM drafts WHERE tenant_id = %s AND id = %s",
        (tenant_id, draft_id),
    ).fetchone()
    if draft_row is None:
        return None
    conversation_id, path_chosen = draft_row
    if path_chosen != "approve":
        return None  # only an approved confirmation shares the address

    tenant_row = conn.execute(
        "SELECT address_visibility, addr_street, addr_city, addr_zip, addr_access_txt "
        "FROM tenants WHERE id = %s",
        (tenant_id,),
    ).fetchone()
    if tenant_row is None:
        return None
    address_visibility, street, city, zip_code, access_txt = tenant_row
    address_line = format_address_line(street, zip_code, city)
    # Private + a real address (street present) is the only case that shares.
    if address_visibility != "private" or not address_line:
        return None

    text = address_line if not access_txt else f"{address_line}\n\n{access_txt}"
    message_id = str(uuid.uuid4())
    # kind='address' is a local-only marker (same pattern as the worker's
    # kind='system' missed-call rows): WhatsApp still receives plain text via
    # the outbound envelope, but the app can render the design's address card
    # with its "sent automatically" tag instead of an anonymous text bubble.
    conn.execute(
        "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
        "VALUES (%s, %s, %s, 'agent', 'address', %s, now())",
        (message_id, tenant_id, str(conversation_id), text),
    )
    outbound_sender(tenant_id, str(conversation_id), message_id, text)
    return message_id
