"""WhatsApp session status and linking (SPEC.md section 10.5, section
15 Phase 4). Status is a read-only view of wa_sessions, the table
transport/baileys-worker's SessionRepository already writes to as a
real worker connects (session-store.ts) - including qr_code, which
the worker fills in while waiting for a scan. Linking launches a real
per-tenant Fargate task (ecs:RunTask) and records the returned task
ARN as wa_sessions.worker_task_id, the session-to-worker registry
SPEC.md section 15 Phase 4 calls for.
"""
from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

# (tenant_id) -> the launched task's ARN
WorkerLauncher = Callable[[str], str]


def fetch_wa_session_status(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    row = conn.execute(
        "SELECT phone_number, status, last_seen_at, qr_code FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)
    ).fetchone()
    if row is None:
        return {"phone_number": None, "status": None, "last_seen_at": None, "qr_code": None}
    phone_number, status, last_seen_at, qr_code = row
    return {
        "phone_number": phone_number,
        "status": status,
        "last_seen_at": last_seen_at.isoformat() if last_seen_at else None,
        "qr_code": qr_code,
    }


def handle_get_wa_session_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        status = fetch_wa_session_status(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(status)}


def handle_create_wa_session_link_request(
    conn: psycopg.Connection, launch_worker: WorkerLauncher, event: dict[str, Any]
) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    task_arn = launch_worker(tenant_id)

    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, qr_code) VALUES (%s, %s, 'connecting', NULL) "
            "ON CONFLICT (tenant_id) DO UPDATE SET worker_task_id = %s, status = 'connecting', qr_code = NULL",
            (tenant_id, task_arn, task_arn),
        )
    return {"statusCode": 202, "body": json.dumps({"status": "launching"})}
