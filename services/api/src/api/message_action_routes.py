"""React to / forward a message (SPEC.md section 10.2 msgMenu, B1
messaging extras). Same posture as message_edit_routes.py: the row is
touched here, then an outbound envelope is enqueued for the Baileys
worker to actually talk to WhatsApp.

- React: WhatsApp allows one reaction per (message, actor); re-reacting
  replaces, an empty emoji removes. We record the business side
  (actor='agent') into message_reactions and mirror it to the worker as
  a `react` envelope. Any message can be reacted to, including the
  customer's - unlike edit/delete, which are our-messages-only.
- Forward: resend an existing message's content to another number. This
  is a real WhatsApp send (costs money, ban risk), so it is rate limited
  like a manual send.
"""
from __future__ import annotations

import json
import re
from typing import Any

import psycopg
from shared.audit import write_audit_log
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id
from .conversation_actions import OutboundSender
from .notify import NotifSender
from .rate_limit import check_and_increment

_REACT_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/messages/(?P<message_id>[^/]+)/react$")
_FORWARD_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/messages/(?P<message_id>[^/]+)/forward$")

# E.164-ish: a leading + and 6-15 digits. Deliberately loose - the worker
# and WhatsApp do the real validation; this only rejects obvious junk.
_PHONE_PATTERN = re.compile(r"^\+\d{6,15}$")


def _load_message(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, message_id: str
) -> tuple[str | None, Any, str, str, str | None, str | None] | None:
    # Returns (wa_message_id, deleted_at, author, kind, content, media_s3_key).
    # author drives the from_me flags (ours vs the customer's message); the
    # content columns let forward resend the source message body.
    return conn.execute(
        "SELECT wa_message_id, deleted_at, author, kind, content, media_s3_key FROM messages "
        "WHERE tenant_id = %s AND conversation_id = %s AND id = %s",
        (tenant_id, conversation_id, message_id),
    ).fetchone()


def _is_from_me(author: str) -> bool:
    # Anything we sent (AI 'agent' or manual 'provider') is our own message on
    # WhatsApp; only 'customer' is the other party's.
    return author != "customer"


def _location_coords(content: str | None) -> tuple[float, float] | None:
    # Location messages carry "lat,lng" in content (kind='location'); parse
    # defensively so a malformed value just falls back to a text forward.
    if not content:
        return None
    parts = content.split(",")
    if len(parts) != 2:
        return None
    try:
        return float(parts[0].strip()), float(parts[1].strip())
    except ValueError:
        return None


def handle_react_message_request(
    conn: psycopg.Connection, outbound_sender: OutboundSender, notif_sender: NotifSender, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _REACT_PATTERN.match(path)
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

    # emoji is intentionally allowed to be '' - that is the WhatsApp "remove
    # my reaction" signal, not a validation error.
    emoji = body.get("emoji")
    if emoji is None or not isinstance(emoji, str):
        return {"statusCode": 400, "body": json.dumps({"error": "emoji is required"})}

    conversation_id = match.group("conversation_id")
    message_id = match.group("message_id")

    with tenant_scope(conn, tenant_id):
        row = _load_message(conn, tenant_id, conversation_id, message_id)
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        wa_message_id, deleted_at, author, _kind, _content, _media = row
        if deleted_at is not None:
            return {"statusCode": 409, "body": json.dumps({"error": "message already deleted"})}
        if wa_message_id is None:
            return {"statusCode": 409, "body": json.dumps({"error": "message not sent yet"})}

        if emoji == "":
            conn.execute(
                "DELETE FROM message_reactions WHERE tenant_id = %s AND message_id = %s AND actor = 'agent'",
                (tenant_id, message_id),
            )
        else:
            conn.execute(
                "INSERT INTO message_reactions (tenant_id, message_id, actor, emoji) "
                "VALUES (%s, %s, 'agent', %s) "
                "ON CONFLICT (message_id, actor) DO UPDATE SET emoji = EXCLUDED.emoji, updated_at = now()",
                (tenant_id, message_id, emoji),
            )

    outbound_sender(
        {
            "action": "react",
            "tenant_id": tenant_id,
            "conversation_id": conversation_id,
            "message_id": message_id,
            "wa_message_id": wa_message_id,
            "emoji": emoji,
            # Tells the worker whose message key to react to: our own message
            # vs the customer's. Defaults false on the worker; we send it always.
            "target_from_me": _is_from_me(author),
        }
    )
    notif_sender(tenant_id, "message_updated", {"conversation_id": conversation_id, "message_id": message_id})
    return {"statusCode": 202, "body": json.dumps({"status": "reacted", "emoji": emoji})}


def handle_forward_message_request(
    conn: psycopg.Connection, outbound_sender: OutboundSender, notif_sender: NotifSender, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _FORWARD_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    # A forward is a real outbound WhatsApp message, same cost/ban risk as a
    # manual send, so it shares the send rate limit budget posture.
    if not check_and_increment(conn, tenant_id, "send_message", limit=30, window_seconds=60):
        return {"statusCode": 429, "body": json.dumps({"error": "too many messages, slow down"})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    to_phone_number = (body.get("to_phone_number") or "").strip()
    if not _PHONE_PATTERN.match(to_phone_number):
        return {"statusCode": 400, "body": json.dumps({"error": "to_phone_number must be E.164 (+digits)"})}

    conversation_id = match.group("conversation_id")
    message_id = match.group("message_id")

    with tenant_scope(conn, tenant_id):
        row = _load_message(conn, tenant_id, conversation_id, message_id)
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        wa_message_id, deleted_at, _author, kind, content, media_s3_key = row
        if deleted_at is not None:
            return {"statusCode": 409, "body": json.dumps({"error": "message already deleted"})}
        if wa_message_id is None:
            return {"statusCode": 409, "body": json.dumps({"error": "message not sent yet"})}
        write_audit_log(conn, tenant_id, "provider", "message_forwarded", "message", message_id)

    # The worker's forward is a content RESEND, so it needs the source body,
    # not just the destination. Carry kind + text/media, and for a location
    # split the stored "lat,lng" into coordinates.
    envelope: dict[str, Any] = {
        "action": "forward",
        "tenant_id": tenant_id,
        "conversation_id": conversation_id,
        "message_id": message_id,
        "wa_message_id": wa_message_id,
        "to_phone_number": to_phone_number,
        "kind": kind,
        "text": content or "",
        "media_s3_key": media_s3_key,
    }
    coords = _location_coords(content) if kind == "location" else None
    if coords is not None:
        envelope["latitude"], envelope["longitude"] = coords
    outbound_sender(envelope)
    notif_sender(tenant_id, "message_forwarded", {"conversation_id": conversation_id, "message_id": message_id})
    return {"statusCode": 202, "body": json.dumps({"status": "forwarded", "to_phone_number": to_phone_number})}
