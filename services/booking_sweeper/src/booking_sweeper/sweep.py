"""Booking state-machine sweep (SPEC.md section 5.2). Pure logic, no
LLM call ever - the IAM policy already forbids Bedrock for this
service (section 11.5); this code must not need it either.

One sweep, not per-booking schedules (section 11.2): sweep_all_tenants
loops every active tenant (tenants itself carries no RLS) and runs
each transition query inside shared.tenant_scope per tenant, the same
enforcement boundary as everywhere else rather than a bypass-RLS role.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope


@dataclass
class NotifEvent:
    tenant_id: str
    event: str
    payload: dict[str, Any]


def sweep_all_tenants(conn: psycopg.Connection, now: datetime | None = None) -> list[NotifEvent]:
    now = now or datetime.now(timezone.utc)
    tenant_ids = [row[0] for row in conn.execute("SELECT id FROM tenants WHERE status = 'active'").fetchall()]
    events: list[NotifEvent] = []
    for tenant_id in tenant_ids:
        events.extend(sweep_tenant(conn, str(tenant_id), now))
    return events


def sweep_tenant(conn: psycopg.Connection, tenant_id: str, now: datetime) -> list[NotifEvent]:
    events: list[NotifEvent] = []
    with tenant_scope(conn, tenant_id):
        tenant_row = conn.execute(
            "SELECT confirmation_window_min, approval_timeout_min, approval_timeout_behavior "
            "FROM tenants WHERE id = %s",
            (tenant_id,),
        ).fetchone()
        confirmation_window_min, approval_timeout_min, approval_timeout_behavior = tenant_row

        _enter_awaiting_confirmation(conn, tenant_id, now, confirmation_window_min)
        events.extend(_expire_unconfirmed(conn, tenant_id, now))
        events.extend(_handle_approval_timeouts(conn, tenant_id, now, approval_timeout_min, approval_timeout_behavior))
    return events


def _enter_awaiting_confirmation(conn: psycopg.Connection, tenant_id: str, now: datetime, confirmation_window_min: int) -> None:
    threshold = now + timedelta(minutes=confirmation_window_min)
    rows = conn.execute(
        "SELECT id FROM bookings WHERE tenant_id = %s AND state = 'tentative' AND starts_at <= %s",
        (tenant_id, threshold),
    ).fetchall()
    for (booking_id,) in rows:
        _transition(conn, tenant_id, booking_id, "awaiting_customer_confirmation")


def _expire_unconfirmed(conn: psycopg.Connection, tenant_id: str, now: datetime) -> list[NotifEvent]:
    rows = conn.execute(
        "SELECT id, customer_id FROM bookings "
        "WHERE tenant_id = %s AND state = 'awaiting_customer_confirmation' AND starts_at <= %s",
        (tenant_id, now),
    ).fetchall()
    events = []
    for booking_id, customer_id in rows:
        _transition(conn, tenant_id, booking_id, "expired")
        conn.execute(
            "UPDATE customers SET expired_count = expired_count + 1 WHERE tenant_id = %s AND id = %s",
            (tenant_id, customer_id),
        )
        events.append(NotifEvent(tenant_id, "booking_expired", {"booking_id": str(booking_id)}))
    return events


def _handle_approval_timeouts(
    conn: psycopg.Connection, tenant_id: str, now: datetime, approval_timeout_min: int, behavior: str
) -> list[NotifEvent]:
    # A narrow one-tick-wide window rather than "updated_at <= threshold":
    # confirmation_pending_approval rows are not otherwise touched while
    # waiting, so a plain "<=" comparison would keep matching - and
    # re-notifying - on every subsequent sweep until the provider acts.
    # The window assumes the sweep actually runs every minute (section
    # 11.2); a missed tick means a missed reminder, not a duplicate one.
    window_end = now - timedelta(minutes=approval_timeout_min)
    window_start = window_end - timedelta(minutes=1)
    rows = conn.execute(
        "SELECT id FROM bookings WHERE tenant_id = %s AND state = 'confirmation_pending_approval' "
        "AND updated_at > %s AND updated_at <= %s",
        (tenant_id, window_start, window_end),
    ).fetchall()
    events = []
    for (booking_id,) in rows:
        if behavior == "auto_approve":
            _transition(conn, tenant_id, booking_id, "confirmed")
            events.append(NotifEvent(tenant_id, "approval_auto_approved", {"booking_id": str(booking_id)}))
        else:
            events.append(NotifEvent(tenant_id, "approval_timeout_reminder", {"booking_id": str(booking_id)}))
    return events


def _transition(conn: psycopg.Connection, tenant_id: str, booking_id: Any, new_state: str) -> None:
    entry = [{"state": new_state, "at": datetime.now(timezone.utc).isoformat(), "actor": "system"}]
    conn.execute(
        "UPDATE bookings SET state = %s, state_history = state_history || %s::jsonb "
        "WHERE tenant_id = %s AND id = %s",
        (new_state, Jsonb(entry), tenant_id, booking_id),
    )
