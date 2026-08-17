"""Conversations list and detail endpoints (SPEC.md section 10.1 Inbox,
section 10.2 conversation view). Real routing for exactly what those
two screens need - the rest of the eventual CRUD surface is app-driven
work, built alongside the screens that need it.
"""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id
from .customer_routes import resolved_name_sql

_CONVERSATION_DETAIL_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)$")

# key -> a short-lived presigned GET url; None when no media store is wired
# (e.g. most tests, which never seed a media_s3_key anyway).
PresignGet = Callable[[str], str]


def tenant_ai_blocked(conn: psycopg.Connection, tenant_id: str) -> bool:
    """The posé blocked-AI gate: without at least one active service or
    without a studio address the AI cannot run at all, and every approval
    surface must go quiet together (design README, "The blocked-AI gate").
    An address counts as present only when street AND city are both filled
    (ADDRESS_CHANGE.md section 5); postcode and access notes are optional.
    Derived, never stored, so it can't go stale.
    """
    row = conn.execute(
        "SELECT EXISTS (SELECT 1 FROM services s WHERE s.tenant_id = t.id AND s.active), "
        "btrim(coalesce(t.addr_street, '')) <> '' AND btrim(coalesce(t.addr_city, '')) <> '' "
        "FROM tenants t WHERE t.id = %s",
        (tenant_id,),
    ).fetchone()
    if row is None:
        return True
    has_active_service, has_address = row
    return not (has_active_service and has_address)


def list_conversations(conn: psycopg.Connection, tenant_id: str) -> list[dict[str, Any]]:
    ai_blocked = tenant_ai_blocked(conn, tenant_id)
    rows = conn.execute(
        f"SELECT conv.id, {resolved_name_sql('c')} AS customer_name, "
        "c.phone_number, c.photo_url, c.tags, "
        "lm.content AS last_message_preview, lm.kind AS last_message_kind, "
        # Inbox delivery ticks (issue #5) + media preview (issue #10) for the
        # LAST message: who authored it, its WhatsApp delivery status, and a
        # voice note's duration / a document's file name.
        "lm.author AS last_message_author, lm.status AS last_message_status, "
        "lm.media_duration_sec AS last_message_duration_sec, lm.media_filename AS last_message_filename, "
        "conv.last_message_at, conv.unread_count, conv.ai_status, "
        "conv.pinned, conv.muted, conv.archived, conv.unread_marked, "
        "EXISTS ("
        "  SELECT 1 FROM drafts d WHERE d.tenant_id = conv.tenant_id AND d.conversation_id = conv.id "
        "  AND d.status = 'pending_approval'"
        ") AS has_pending_draft "
        "FROM conversations conv "
        # Scoped ONLY by tenant_id (below), never by the current
        # wa_sessions.phone_number - so switching WhatsApp numbers never hides a
        # tenant's past conversations (issue #11). LEFT JOIN, not INNER, so the
        # customers row can never drop a conversation from the Inbox: a
        # conversation.customer_id FK guarantees a customer today, but the LEFT
        # JOIN keeps the guarantee "every tenant conversation lists" independent
        # of the customers table (a missing/renamed customer just reads name and
        # phone NULL instead of vanishing the row).
        "LEFT JOIN customers c ON c.id = conv.customer_id AND c.tenant_id = conv.tenant_id "
        "LEFT JOIN LATERAL ("
        "  SELECT content, kind, author, status, media_duration_sec, media_filename "
        "  FROM messages m WHERE m.tenant_id = conv.tenant_id AND m.conversation_id = conv.id "
        "  ORDER BY m.sent_at DESC LIMIT 1"
        ") lm ON true "
        "WHERE conv.tenant_id = %s "
        "ORDER BY conv.last_message_at DESC NULLS LAST",
        (tenant_id,),
    ).fetchall()
    result: list[dict[str, Any]] = []
    for (
        conversation_id,
        customer_name,
        phone_number,
        photo_url,
        tags,
        last_message_preview,
        last_message_kind,
        last_message_author,
        last_message_status,
        last_message_duration_sec,
        last_message_filename,
        last_message_at,
        unread_count,
        ai_status,
        pinned,
        muted,
        archived,
        unread_marked,
        has_pending_draft,
    ) in rows:
        # "From me" = the business side: an AI reply ('agent') or a message the
        # owner sent themselves ('provider'). A customer/system last message is
        # not ours and carries no delivery status we track.
        last_message_from_me = last_message_author in ("agent", "provider")
        result.append(
            {
                "conversation_id": str(conversation_id),
                # Resolved server-side (override -> saved contact name ->
                # WhatsApp push name -> first_name -> number), so the Inbox shows
                # the same name as the contact sheet without any client logic.
                "customer_name": customer_name,
                # The contact's WhatsApp profile-photo URL for the row avatar;
                # null -> the app draws the neutral silhouette placeholder.
                "photo_url": photo_url,
                # phone_number seeds the new-chat default contact; tags drive the
                # REGULAR badge + row tags on the Inbox.
                "phone_number": phone_number,
                "tags": list(tags or []),
                "last_message_preview": last_message_preview,
                # Lets the Inbox label a non-text last message ("Photo"/"Voice note"/…).
                "last_message_kind": last_message_kind,
                # Inbox ticks (issue #5): whether the last message was ours and,
                # if so, its delivery state ("sent"|"delivered"|"read"|"failed").
                # None for an inbound/customer last message.
                "last_message_from_me": last_message_from_me,
                "last_message_status": last_message_status if last_message_from_me else None,
                # Inbox media preview (issue #10): voice-note length in seconds
                # and a document's file name, for the last message only. None
                # for any non-media last message.
                "last_message_duration_sec": last_message_duration_sec,
                "last_message_filename": last_message_filename,
                "last_message_at": last_message_at.isoformat() if last_message_at else None,
                "unread_count": unread_count,
                "ai_status": ai_status,
                # Inbox row overrides (pin/mute/archive/mark-unread), all
                # provider-side flags the app filters and sorts by.
                "pinned": pinned,
                "muted": muted,
                "archived": archived,
                "unread_marked": unread_marked,
                # A pending AI draft awaiting the provider - but a blocked tenant
                # (no active service or no address) reads false on every row, so
                # the APPROVE badges, count and "For you" filter all go quiet
                # together instead of claiming an approval the AI can't act on.
                "needs_approval": has_pending_draft and not ai_blocked,
            }
        )
    return result


def handle_list_conversations_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        conversations = list_conversations(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps({"conversations": conversations})}


def fetch_conversation_detail(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, presign_get: PresignGet | None = None
) -> dict[str, Any] | None:
    conv_row = conn.execute(
        f"SELECT conv.id, conv.customer_id, {resolved_name_sql('c')} AS customer_name, c.photo_url, conv.ai_status, "
        "conv.current_step, conv.completed_steps "
        "FROM conversations conv JOIN customers c ON c.id = conv.customer_id AND c.tenant_id = conv.tenant_id "
        "WHERE conv.tenant_id = %s AND conv.id = %s",
        (tenant_id, conversation_id),
    ).fetchone()
    if conv_row is None:
        return None
    row_id, customer_id, customer_name, photo_url, ai_status, current_step, completed_steps = conv_row

    flow_step_rows = conn.execute(
        'SELECT key, required FROM flow_steps WHERE tenant_id = %s AND enabled = true ORDER BY "order"',
        (tenant_id,),
    ).fetchall()

    message_rows = conn.execute(
        "SELECT id, author, kind, content, sent_at, wa_message_id, deleted_at, media_s3_key, "
        "status, quoted_wa_message_id, edited FROM messages "
        "WHERE tenant_id = %s AND conversation_id = %s ORDER BY sent_at ASC",
        (tenant_id, conversation_id),
    ).fetchall()

    # Reactions for every message in this thread, grouped by message. The app
    # renders these as badges on the bubble; ordered by created_at so the
    # display order is stable.
    reaction_rows = conn.execute(
        "SELECT mr.message_id, mr.actor, mr.emoji FROM message_reactions mr "
        "JOIN messages m ON m.id = mr.message_id AND m.tenant_id = mr.tenant_id "
        "WHERE mr.tenant_id = %s AND m.conversation_id = %s ORDER BY mr.created_at ASC",
        (tenant_id, conversation_id),
    ).fetchall()
    reactions_by_message: dict[str, list[dict[str, str]]] = {}
    for reaction_message_id, actor, emoji in reaction_rows:
        reactions_by_message.setdefault(str(reaction_message_id), []).append({"actor": actor, "emoji": emoji})

    messages = [
        {
            "message_id": str(message_id),
            "author": author,
            "kind": kind,
            "content": content,
            "sent_at": sent_at.isoformat(),
            "wa_message_id": wa_message_id,
            "deleted_at": deleted_at.isoformat() if deleted_at else None,
            "media_url": presign_get(media_s3_key) if media_s3_key and presign_get else None,
            # B1 messaging extras: delivery ticks, reply-quote target, reactions.
            "status": status,
            "quoted_wa_message_id": quoted_wa_message_id,
            "reactions": reactions_by_message.get(str(message_id), []),
            "edited": bool(edited),
        }
        for message_id, author, kind, content, sent_at, wa_message_id, deleted_at, media_s3_key, status, quoted_wa_message_id, edited in message_rows
    ]

    draft_row = conn.execute(
        "SELECT id, purpose, path_chosen, booking_id, versions FROM drafts "
        "WHERE tenant_id = %s AND conversation_id = %s AND status = 'pending_approval' "
        "ORDER BY created_at DESC LIMIT 1",
        (tenant_id, conversation_id),
    ).fetchone()
    pending_draft = None
    if draft_row is not None:
        draft_id, purpose, path_chosen, booking_id, versions = draft_row
        # The confirmation-request card shows a "<service> · <time>" pill; join
        # the draft's booking to its service to supply it (nullable when the
        # draft has no booking, e.g. a non-booking approval).
        service_label = None
        slot_time = None
        if booking_id is not None:
            booking = conn.execute(
                "SELECT s.labels, b.starts_at FROM bookings b JOIN services s ON s.id = b.service_id "
                "WHERE b.tenant_id = %s AND b.id = %s",
                (tenant_id, booking_id),
            ).fetchone()
            if booking is not None:
                labels, starts_at = booking
                if isinstance(labels, dict) and labels:
                    first = next(iter(labels.values()), None)
                    if isinstance(first, dict):
                        service_label = first.get("name")
                slot_time = starts_at.isoformat() if starts_at else None
        pending_draft = {
            "draft_id": str(draft_id),
            "purpose": purpose,
            "path_chosen": path_chosen,
            "booking_id": str(booking_id) if booking_id else None,
            "text": versions[-1]["text"] if versions else "",
            "service_label": service_label,
            "slot_time": slot_time,
        }

    return {
        "conversation_id": str(row_id),
        "customer_id": str(customer_id),
        # Resolved name (override -> saved contact -> push name -> number) +
        # profile-photo URL for the chat header avatar (null -> silhouette).
        "customer_name": customer_name,
        "photo_url": photo_url,
        "ai_status": ai_status,
        "messages": messages,
        "pending_draft": pending_draft,
        "flow_progress": {
            "current_step": current_step,
            "completed_steps": list(completed_steps or []),
            "steps": [{"key": key, "required": required} for key, required in flow_step_rows],
        },
    }


def handle_get_conversation_request(
    conn: psycopg.Connection, event: dict[str, Any], presign_get: PresignGet | None = None
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _CONVERSATION_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        detail = fetch_conversation_detail(conn, tenant_id, match.group("conversation_id"), presign_get)

    # A conversation that does not exist and one that belongs to another
    # tenant look identical here (RLS already filters it out of the
    # query) - both a plain 404, never a 403 that would confirm the id.
    if detail is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    return {"statusCode": 200, "body": json.dumps(detail)}
