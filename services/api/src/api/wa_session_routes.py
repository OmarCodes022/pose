"""WhatsApp session status (SPEC.md section 10.5): read-only view of
wa_sessions, the table transport/baileys-worker's SessionRepository
already writes to as a real worker connects (session-store.ts). Only
a status read this pass - re-linking a number means launching a new
per-tenant worker container and streaming back a QR code, which is
the session-to-worker registry and provisioning work SPEC.md section
15 Phase 4 owns; building a fake trigger for that here would be
exactly the kind of inert stand-in this project avoids.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id


def fetch_wa_session_status(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    row = conn.execute(
        "SELECT phone_number, status, last_seen_at FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)
    ).fetchone()
    if row is None:
        return {"phone_number": None, "status": None, "last_seen_at": None}
    phone_number, status, last_seen_at = row
    return {
        "phone_number": phone_number,
        "status": status,
        "last_seen_at": last_seen_at.isoformat() if last_seen_at else None,
    }


def handle_get_wa_session_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        status = fetch_wa_session_status(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(status)}
