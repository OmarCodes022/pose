"""WhatsApp session status and linking (SPEC.md section 10.5, section
15 Phase 4). Status is a read-only view of wa_sessions, the table
transport/baileys-worker's SessionRepository already writes to as a
real worker connects (session-store.ts) - including qr_code and
pairing_code, which the worker fills in while waiting for the
provider to complete linking. Linking launches a real per-tenant
Fargate task (ecs:RunTask) and records the returned task ARN as
wa_sessions.worker_task_id, the session-to-worker registry SPEC.md
section 15 Phase 4 calls for.

An optional phone_number in the link request switches the worker to
WhatsApp's "link with phone number" flow (a typed pairing code)
instead of a QR code - QR linking inherently needs a second screen to
display the code while the phone's WhatsApp scans it, which does not
work if the provider only has the one phone the app itself is
running on.
"""
from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

logger = logging.getLogger(__name__)

# (tenant_id, phone_number or None) -> the launched task's ARN
WorkerLauncher = Callable[[str, str | None], str]
# (task_arn) -> None. Stops a running worker task; a no-op if it is
# already gone, so callers never have to check first.
WorkerStopper = Callable[[str], None]

# WhatsApp numbers are E.164: a leading + then 7-15 digits, first digit
# non-zero. Validated before launching a worker so a typo never spins up
# a Fargate task that can only fail, and never reaches Baileys as a
# malformed pairing target.
_E164_RE = re.compile(r"^\+[1-9]\d{6,14}$")

# Minimum seconds between launches while a link is already in flight. A
# provider tapping Re-link repeatedly (or a double-submit) must not
# relaunch a fresh worker each time: that kills the in-flight pairing
# code and, repeated fast enough, gets the WhatsApp number flagged for
# abusive device-linking. One in-flight attempt is allowed to run its
# course; a genuine retry waits out this short window.
LINK_COOLDOWN_SECONDS = 15


def _error(status_code: int, message: str) -> dict[str, Any]:
    return {"statusCode": status_code, "body": json.dumps({"error": message})}


def fetch_wa_session_status(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    row = conn.execute(
        "SELECT phone_number, status, last_seen_at, qr_code, pairing_code FROM wa_sessions WHERE tenant_id = %s",
        (tenant_id,),
    ).fetchone()
    if row is None:
        return {"phone_number": None, "status": None, "last_seen_at": None, "qr_code": None, "pairing_code": None}
    phone_number, status, last_seen_at, qr_code, pairing_code = row
    return {
        "phone_number": phone_number,
        "status": status,
        "last_seen_at": last_seen_at.isoformat() if last_seen_at else None,
        "qr_code": qr_code,
        "pairing_code": pairing_code,
    }


def handle_get_wa_session_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return _error(exc.status_code, exc.message)

    with tenant_scope(conn, tenant_id):
        status = fetch_wa_session_status(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(status)}


def handle_create_wa_session_link_request(
    conn: psycopg.Connection, launch_worker: WorkerLauncher, stop_worker: WorkerStopper, event: dict[str, Any]
) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return _error(exc.status_code, exc.message)

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return _error(400, "invalid JSON body")

    phone_number = body.get("phone_number") or None
    if phone_number is not None:
        phone_number = str(phone_number).strip()
        if not _E164_RE.match(phone_number):
            return _error(400, "Enter a valid WhatsApp number in international format, for example +33612345678.")

    # One transaction guards the whole read-decide-launch-write so
    # concurrent link requests for the same tenant cannot both launch a
    # worker (audit finding: duplicate workers racing the same WhatsApp
    # account). The advisory lock serializes them even before any
    # wa_sessions row exists (a brand-new tenant double-submitting),
    # which a row-level FOR UPDATE could not. It is released on commit.
    with tenant_scope(conn, tenant_id):
        conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (tenant_id,))

        row = conn.execute(
            "SELECT worker_task_id, status, EXTRACT(EPOCH FROM (now() - updated_at)) "
            "FROM wa_sessions WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchone()
        existing_task = row[0] if row else None
        status = row[1] if row else None
        seconds_since_update = row[2] if row else None

        # A link is already in flight and was touched moments ago: reject
        # rather than relaunching, which would invalidate the in-flight
        # code and risk flagging the number. The app surfaces this
        # message and lets the current attempt finish.
        if (
            status == "connecting"
            and seconds_since_update is not None
            and seconds_since_update < LINK_COOLDOWN_SECONDS
        ):
            logger.info("wa-session link rejected (already in progress) tenant=%s", tenant_id)
            return _error(429, "A link attempt is already in progress. Wait a few seconds and try again.")

        # Stop the previous worker before launching a new one, so a
        # tenant only ever has a single live worker. Best-effort: a task
        # that already exited (banned/timed-out) still leaves StopTask a
        # success, and a genuine failure here must not block the relaunch.
        if existing_task:
            try:
                stop_worker(existing_task)
            except Exception:  # noqa: BLE001 - deliberately non-fatal
                logger.warning("failed to stop previous worker %s (continuing)", existing_task, exc_info=True)

        try:
            task_arn = launch_worker(tenant_id, phone_number)
        except Exception:  # noqa: BLE001 - surface a clean error, do not 500
            logger.error("failed to launch worker tenant=%s", tenant_id, exc_info=True)
            return _error(502, "Could not start the WhatsApp link right now. Please try again in a moment.")

        conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, qr_code, pairing_code) "
            "VALUES (%s, %s, 'connecting', NULL, NULL) "
            "ON CONFLICT (tenant_id) DO UPDATE SET worker_task_id = %s, status = 'connecting', "
            "qr_code = NULL, pairing_code = NULL",
            (tenant_id, task_arn, task_arn),
        )

    logger.info("wa-session link launched tenant=%s task=%s", tenant_id, task_arn)
    return {"statusCode": 202, "body": json.dumps({"status": "launching"})}
