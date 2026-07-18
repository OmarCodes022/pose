"""Conversations list endpoint (SPEC.md section 10.1 Inbox). Real
routing for exactly what the Inbox screen needs - the rest of the
eventual CRUD surface is app-driven work, built alongside the screens
that need it.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id


def list_conversations(conn: psycopg.Connection, tenant_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT conv.id, COALESCE(c.display_name, c.first_name) AS customer_name, "
        "lm.content AS last_message_preview, conv.last_message_at, conv.unread_count, conv.ai_status "
        "FROM conversations conv "
        "JOIN customers c ON c.id = conv.customer_id AND c.tenant_id = conv.tenant_id "
        "LEFT JOIN LATERAL ("
        "  SELECT content FROM messages m WHERE m.tenant_id = conv.tenant_id AND m.conversation_id = conv.id "
        "  ORDER BY m.sent_at DESC LIMIT 1"
        ") lm ON true "
        "WHERE conv.tenant_id = %s "
        "ORDER BY conv.last_message_at DESC NULLS LAST",
        (tenant_id,),
    ).fetchall()
    return [
        {
            "conversation_id": str(conversation_id),
            "customer_name": customer_name,
            "last_message_preview": last_message_preview,
            "last_message_at": last_message_at.isoformat() if last_message_at else None,
            "unread_count": unread_count,
            "ai_status": ai_status,
        }
        for conversation_id, customer_name, last_message_preview, last_message_at, unread_count, ai_status in rows
    ]


def handle_list_conversations_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        conversations = list_conversations(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps({"conversations": conversations})}
