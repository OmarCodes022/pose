"""Edit / delete own sent messages (SPEC.md section 10.2, transport
permitting). Only messages this side actually sent (author agent or
provider) can be touched, and only once a wa_message_id is on file -
otherwise the Baileys worker has nothing to point an edit/delete at
yet. Editing overwrites messages.content in place; deleting is a soft
delete_at marker, matching db/migrations/0005_message_deleted_at.sql.

Both actions enqueue onto the outbound queue exactly like a fresh
send (conversation_actions.py), just with a different action tag -
agent-runner and the Baileys worker are the ones that actually talk
to WhatsApp.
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

_MESSAGE_DETAIL_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/messages/(?P<message_id>[^/]+)$")


def _load_own_message(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, message_id: str
) -> tuple[str, str | None, Any] | None:
    return conn.execute(
        "SELECT author, wa_message_id, deleted_at FROM messages "
        "WHERE tenant_id = %s AND conversation_id = %s AND id = %s",
        (tenant_id, conversation_id, message_id),
    ).fetchone()


def handle_edit_message_request(
    conn: psycopg.Connection, outbound_sender: OutboundSender, notif_sender: NotifSender, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _MESSAGE_DETAIL_PATTERN.match(path)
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

    text = (body.get("text") or "").strip()
    if not text:
        return {"statusCode": 400, "body": json.dumps({"error": "text is required"})}

    conversation_id = match.group("conversation_id")
    message_id = match.group("message_id")

    with tenant_scope(conn, tenant_id):
        row = _load_own_message(conn, tenant_id, conversation_id, message_id)
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        author, wa_message_id, deleted_at = row

        if author == "customer":
            return {"statusCode": 403, "body": json.dumps({"error": "cannot edit a customer message"})}
        if deleted_at is not None:
            return {"statusCode": 409, "body": json.dumps({"error": "message already deleted"})}
        if wa_message_id is None:
            return {"statusCode": 409, "body": json.dumps({"error": "message not sent yet"})}

        conn.execute(
            "UPDATE messages SET content = %s WHERE tenant_id = %s AND id = %s",
            (text, tenant_id, message_id),
        )

    outbound_sender(
        {
            "action": "edit",
            "tenant_id": tenant_id,
            "conversation_id": conversation_id,
            "message_id": message_id,
            "wa_message_id": wa_message_id,
            "text": text,
        }
    )
    notif_sender(tenant_id, "message_updated", {"conversation_id": conversation_id, "message_id": message_id})
    return {"statusCode": 200, "body": json.dumps({"status": "edited"})}


def handle_delete_message_request(
    conn: psycopg.Connection, outbound_sender: OutboundSender, notif_sender: NotifSender, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _MESSAGE_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    conversation_id = match.group("conversation_id")
    message_id = match.group("message_id")

    with tenant_scope(conn, tenant_id):
        row = _load_own_message(conn, tenant_id, conversation_id, message_id)
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        author, wa_message_id, deleted_at = row

        if author == "customer":
            return {"statusCode": 403, "body": json.dumps({"error": "cannot delete a customer message"})}
        if deleted_at is not None:
            return {"statusCode": 409, "body": json.dumps({"error": "message already deleted"})}
        if wa_message_id is None:
            return {"statusCode": 409, "body": json.dumps({"error": "message not sent yet"})}

        conn.execute(
            "UPDATE messages SET deleted_at = now() WHERE tenant_id = %s AND id = %s",
            (tenant_id, message_id),
        )
        write_audit_log(conn, tenant_id, author, "message_deleted", "message", message_id)

    outbound_sender(
        {
            "action": "delete",
            "tenant_id": tenant_id,
            "conversation_id": conversation_id,
            "message_id": message_id,
            "wa_message_id": wa_message_id,
        }
    )
    notif_sender(tenant_id, "message_updated", {"conversation_id": conversation_id, "message_id": message_id})
    return {"statusCode": 200, "body": json.dumps({"status": "deleted"})}
