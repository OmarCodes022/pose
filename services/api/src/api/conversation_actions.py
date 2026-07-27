"""Conversation-scoped write actions (SPEC.md section 10.2 takeover):
take over (AI auto-pauses the moment the provider sends a manual
message, or the provider explicitly takes over), resume (one tap back
to auto), sending a manual message as the provider, and the posé Inbox
row overrides (pin / mute / archive / mark-unread). Separate from
conversation_routes.py, which is read-only.
"""
from __future__ import annotations

import json
import re
import uuid
from collections.abc import Callable
from typing import Any

import psycopg
from shared.audit import write_audit_log
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id
from .notify import NotifSender
from .rate_limit import check_and_increment

# takes a single envelope dict (action/tenant_id/conversation_id/message_id/...)
OutboundSender = Callable[[dict[str, Any]], None]

_TAKEOVER_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/takeover$")
_RESUME_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/resume$")
_SEND_MESSAGE_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/messages$")
_MARK_READ_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/read$")
_UPDATE_FLAGS_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)$")

# The four Inbox row overrides from the posé design, in the order they
# appear in the swipe-actions panel (pin / mute / mark-unread / archive
# collapses to this stored set).
_CONVERSATION_FLAGS = ("pinned", "muted", "archived", "unread_marked")

# How many recent inbound messages to acknowledge with a read receipt. A chat
# the operator just opened only needs the tail marked read (WhatsApp reads the
# whole thread up to the newest ack anyway), and this bounds the envelope size.
_READ_RECEIPT_LIMIT = 20


def _set_ai_status(conn: psycopg.Connection, tenant_id: str, conversation_id: str, new_status: str) -> bool:
    row = conn.execute(
        "UPDATE conversations SET ai_status = %s WHERE tenant_id = %s AND id = %s RETURNING id",
        (new_status, tenant_id, conversation_id),
    ).fetchone()
    return row is not None


def _handle_status_change(
    conn: psycopg.Connection, notif_sender: NotifSender, event: dict[str, Any], pattern: re.Pattern[str], new_status: str
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = pattern.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    conversation_id = match.group("conversation_id")
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "SELECT ai_status FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()
        before_status = row[0] if row else None
        updated = _set_ai_status(conn, tenant_id, conversation_id, new_status)
        if updated:
            action = "takeover" if new_status == "manual" else "resume"
            write_audit_log(
                conn,
                tenant_id,
                "provider",
                action,
                "conversation",
                conversation_id,
                before={"ai_status": before_status},
                after={"ai_status": new_status},
            )

    if not updated:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    notif_sender(tenant_id, "ai_status_changed", {"conversation_id": conversation_id, "ai_status": new_status})
    return {"statusCode": 200, "body": json.dumps({"ai_status": new_status})}


def handle_takeover_request(conn: psycopg.Connection, notif_sender: NotifSender, event: dict[str, Any]) -> dict[str, Any]:
    return _handle_status_change(conn, notif_sender, event, _TAKEOVER_PATTERN, "manual")


def handle_resume_request(conn: psycopg.Connection, notif_sender: NotifSender, event: dict[str, Any]) -> dict[str, Any]:
    return _handle_status_change(conn, notif_sender, event, _RESUME_PATTERN, "auto")


def parse_conversation_flags(body: dict[str, Any]) -> dict[str, bool]:
    """The {pinned, muted, archived, unread_marked} subset present in the
    body - any subset, but each value must be a real boolean because it
    goes straight into an UPDATE. Unknown fields are ignored, matching the
    customer/tenant PATCH posture.
    """
    updates: dict[str, bool] = {}
    for field in _CONVERSATION_FLAGS:
        if field in body:
            if not isinstance(body[field], bool):
                raise RequestError(400, f"{field} must be a boolean")
            updates[field] = body[field]
    if not updates:
        raise RequestError(400, "no updatable fields provided")
    return updates


def handle_update_conversation_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    """PATCH /conversations/{id}: the per-conversation Inbox overrides
    (pin / mute / archive / mark-unread). Pure provider-side flags -
    nothing here touches WhatsApp or the AI, so no queue is involved.
    """
    path = event.get("path") or event.get("rawPath") or ""
    match = _UPDATE_FLAGS_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    try:
        updates = parse_conversation_flags(body)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    conversation_id = match.group("conversation_id")
    assignments = ", ".join(f"{field} = %s" for field in updates)
    with tenant_scope(conn, tenant_id):
        # Unknown and cross-tenant look identical here (RLS already filters
        # it out of the query) - both a plain 404, never a 403 that would
        # confirm the id.
        before_row = conn.execute(
            "SELECT pinned, muted, archived, unread_marked FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()
        if before_row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        before = dict(zip(_CONVERSATION_FLAGS, before_row, strict=True))
        after_row = conn.execute(
            f"UPDATE conversations SET {assignments} WHERE tenant_id = %s AND id = %s "
            "RETURNING pinned, muted, archived, unread_marked",
            (*updates.values(), tenant_id, conversation_id),
        ).fetchone()
        after = dict(zip(_CONVERSATION_FLAGS, after_row, strict=True))
        write_audit_log(
            conn,
            tenant_id,
            "provider",
            "conversation_flags_updated",
            "conversation",
            conversation_id,
            before={field: before[field] for field in updates},
            after={field: after[field] for field in updates},
        )
    return {"statusCode": 200, "body": json.dumps(after)}


def handle_mark_read_request(conn: psycopg.Connection, sender: OutboundSender, event: dict[str, Any]) -> dict[str, Any]:
    """POST /conversations/{id}/read: the operator opened the chat in posé.
    Clear the unread badge and send a WhatsApp read receipt for the customer's
    recent inbound messages (turns their ticks blue). The receipt rides the
    same outbound queue the react/forward handlers use.
    """
    path = event.get("path") or event.get("rawPath") or ""
    match = _MARK_READ_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    conversation_id = match.group("conversation_id")
    with tenant_scope(conn, tenant_id):
        updated = conn.execute(
            "UPDATE conversations SET unread_count = 0 WHERE tenant_id = %s AND id = %s RETURNING id",
            (tenant_id, conversation_id),
        ).fetchone()
        if updated is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

        rows = conn.execute(
            "SELECT wa_message_id FROM messages WHERE tenant_id = %s AND conversation_id = %s "
            "AND author = 'customer' AND wa_message_id IS NOT NULL ORDER BY sent_at DESC LIMIT %s",
            (tenant_id, conversation_id, _READ_RECEIPT_LIMIT),
        ).fetchall()

    wa_message_ids = [row[0] for row in rows]
    if wa_message_ids:
        sender(
            {
                "action": "read",
                "tenant_id": tenant_id,
                "conversation_id": conversation_id,
                "wa_message_ids": wa_message_ids,
            }
        )
    return {"statusCode": 200, "body": json.dumps({"status": "read"})}


def handle_send_manual_message_request(
    conn: psycopg.Connection, sender: OutboundSender, notif_sender: NotifSender, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _SEND_MESSAGE_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    # SPEC.md section 15 Phase 4: a real WhatsApp send costs money and
    # can get a number banned if abused, unlike a plain read.
    if not check_and_increment(conn, tenant_id, "send_message", limit=30, window_seconds=60):
        return {"statusCode": 429, "body": json.dumps({"error": "too many messages, slow down"})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    kind = body.get("kind", "text")
    if kind not in ("text", "image"):
        return {"statusCode": 400, "body": json.dumps({"error": "unsupported kind"})}

    text = (body.get("text") or "").strip()
    media_s3_key = body.get("media_s3_key")
    # Reply/quote: the app passes the messages.id it is quoting; we resolve
    # that to the WhatsApp id the worker needs and remember it on the new row
    # so the quote preview survives a reload.
    quoted_message_id = body.get("quoted_message_id")

    if kind == "text" and not text:
        return {"statusCode": 400, "body": json.dumps({"error": "text is required"})}
    if kind == "image" and not media_s3_key:
        return {"statusCode": 400, "body": json.dumps({"error": "media_s3_key is required"})}

    conversation_id = match.group("conversation_id")
    message_id = str(uuid.uuid4())

    with tenant_scope(conn, tenant_id):
        conv_row = conn.execute(
            "SELECT id FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()
        if conv_row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

        quoted_wa_message_id = None
        quoted_from_me = False
        if quoted_message_id is not None:
            quoted_row = conn.execute(
                "SELECT wa_message_id, author FROM messages WHERE tenant_id = %s AND conversation_id = %s AND id = %s",
                (tenant_id, conversation_id, quoted_message_id),
            ).fetchone()
            if quoted_row is None:
                return {"statusCode": 400, "body": json.dumps({"error": "quoted message not found"})}
            if quoted_row[0] is None:
                return {"statusCode": 409, "body": json.dumps({"error": "quoted message not sent yet"})}
            quoted_wa_message_id = quoted_row[0]
            # Our own (agent/provider) vs the customer's message: the worker
            # needs this to build the right quoted message key.
            quoted_from_me = quoted_row[1] != "customer"

        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, media_s3_key, "
            "quoted_wa_message_id, sent_at) VALUES (%s, %s, %s, 'provider', %s, %s, %s, %s, now())",
            (message_id, tenant_id, conversation_id, kind, text or None, media_s3_key, quoted_wa_message_id),
        )
        conn.execute(
            "UPDATE conversations SET ai_status = 'manual', last_message_at = now() WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        )

    envelope: dict[str, Any] = {
        "action": "send",
        "tenant_id": tenant_id,
        "conversation_id": conversation_id,
        "message_id": message_id,
        "kind": kind,
        "text": text,
        "media_s3_key": media_s3_key,
    }
    if quoted_wa_message_id is not None:
        envelope["quoted_wa_message_id"] = quoted_wa_message_id
        envelope["quoted_from_me"] = quoted_from_me
    sender(envelope)
    notif_sender(tenant_id, "message_created", {"conversation_id": conversation_id})
    return {"statusCode": 202, "body": json.dumps({"message_id": message_id})}
