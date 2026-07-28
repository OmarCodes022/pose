"""Calendar endpoints (SPEC.md section 10.4): list bookings in a date
range, booking detail (state, customer, linked conversation), and
manual create/reschedule/cancel. Manual creation and edits go straight
to 'confirmed'/'cancelled_manual' with no flow-completion gating - the
provider is never blocked by the AI's flow (section 10.4), unlike
agent_runner's create_tentative_booking tool which hard-refuses on an
incomplete flow.
"""
from __future__ import annotations

import json
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

import psycopg
from psycopg.types.json import Jsonb
from shared.address import format_address_line
from shared.audit import write_audit_log
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id
from .notify import NotifSender

_BOOKING_DETAIL_PATTERN = re.compile(r"^/bookings/(?P<booking_id>[^/]+)$")

_CANCELLED_STATE = "cancelled_manual"
_CONFIRMED_STATE = "confirmed"
# States a provider may set directly from the app: cancel a booking, or
# confirm a tentative/awaiting one (the posé booking sheet's Confirm
# action). The provider is never gated by the AI flow.
_MANUAL_UPDATE_STATES = {_CANCELLED_STATE, _CONFIRMED_STATE}


def _resolve_label(labels: dict[str, Any] | None, default_language: str | None) -> str | None:
    labels = labels or {}
    label = labels.get(default_language) or next(iter(labels.values()), {})
    return label.get("name")


def _tenant_settings(conn: psycopg.Connection, tenant_id: str) -> tuple[ZoneInfo, str | None]:
    row = conn.execute("SELECT timezone, default_language FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    return ZoneInfo(row[0]), row[1]


def list_bookings(conn: psycopg.Connection, tenant_id: str, date_from: date, date_to: date) -> list[dict[str, Any]]:
    tz, default_language = _tenant_settings(conn, tenant_id)
    range_start_utc = datetime.combine(date_from, time.min, tzinfo=tz).astimezone(timezone.utc)
    range_end_utc = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=tz).astimezone(timezone.utc)

    rows = conn.execute(
        "SELECT b.id, b.customer_id, COALESCE(c.display_name, c.first_name) AS customer_name, "
        "b.service_id, s.labels, b.starts_at, b.ends_at, b.state "
        "FROM bookings b "
        "JOIN customers c ON c.id = b.customer_id AND c.tenant_id = b.tenant_id "
        "JOIN services s ON s.id = b.service_id AND s.tenant_id = b.tenant_id "
        "WHERE b.tenant_id = %s AND b.starts_at >= %s AND b.starts_at < %s "
        "ORDER BY b.starts_at ASC",
        (tenant_id, range_start_utc, range_end_utc),
    ).fetchall()
    return [
        {
            "booking_id": str(booking_id),
            "customer_id": str(customer_id),
            "customer_name": customer_name,
            "service_id": str(service_id),
            "service_name": _resolve_label(labels, default_language),
            "starts_at": starts_at.isoformat(),
            "ends_at": ends_at.isoformat(),
            "state": state,
        }
        for booking_id, customer_id, customer_name, service_id, labels, starts_at, ends_at, state in rows
    ]


def fetch_booking_detail(conn: psycopg.Connection, tenant_id: str, booking_id: str) -> dict[str, Any] | None:
    _, default_language = _tenant_settings(conn, tenant_id)
    row = conn.execute(
        "SELECT b.id, b.customer_id, COALESCE(c.display_name, c.first_name) AS customer_name, "
        "b.service_id, s.labels, b.starts_at, b.ends_at, b.state, b.state_history, b.conversation_id "
        "FROM bookings b "
        "JOIN customers c ON c.id = b.customer_id AND c.tenant_id = b.tenant_id "
        "JOIN services s ON s.id = b.service_id AND s.tenant_id = b.tenant_id "
        "WHERE b.tenant_id = %s AND b.id = %s",
        (tenant_id, booking_id),
    ).fetchone()
    if row is None:
        return None
    (
        row_id,
        customer_id,
        customer_name,
        service_id,
        labels,
        starts_at,
        ends_at,
        state,
        state_history,
        conversation_id,
    ) = row
    return {
        "booking_id": str(row_id),
        "customer_id": str(customer_id),
        "customer_name": customer_name,
        "service_id": str(service_id),
        "service_name": _resolve_label(labels, default_language),
        "starts_at": starts_at.isoformat(),
        "ends_at": ends_at.isoformat(),
        "state": state,
        "state_history": list(state_history or []),
        "conversation_id": str(conversation_id) if conversation_id else None,
    }


def handle_list_bookings_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    params = event.get("queryStringParameters") or {}
    date_from_raw, date_to_raw = params.get("date_from"), params.get("date_to")
    if not date_from_raw or not date_to_raw:
        return {"statusCode": 400, "body": json.dumps({"error": "date_from and date_to are required"})}
    try:
        date_from = date.fromisoformat(date_from_raw)
        date_to = date.fromisoformat(date_to_raw)
    except ValueError:
        return {"statusCode": 400, "body": json.dumps({"error": "date_from and date_to must be YYYY-MM-DD"})}

    with tenant_scope(conn, tenant_id):
        bookings = list_bookings(conn, tenant_id, date_from, date_to)
    return {"statusCode": 200, "body": json.dumps({"bookings": bookings})}


def handle_get_booking_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _BOOKING_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        detail = fetch_booking_detail(conn, tenant_id, match.group("booking_id"))

    if detail is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    return {"statusCode": 200, "body": json.dumps(detail)}


def handle_create_booking_request(conn: psycopg.Connection, notif_sender: NotifSender, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    missing = {"customer_id", "service_id", "starts_at"} - body.keys()
    if missing:
        return {"statusCode": 400, "body": json.dumps({"error": f"missing required fields: {sorted(missing)}"})}

    try:
        starts_dt = datetime.fromisoformat(body["starts_at"])
    except ValueError:
        return {"statusCode": 400, "body": json.dumps({"error": "starts_at must be ISO 8601"})}
    if starts_dt.tzinfo is None:
        return {"statusCode": 400, "body": json.dumps({"error": "starts_at must be timezone-aware"})}
    starts_dt = starts_dt.astimezone(timezone.utc)

    customer_id, service_id = body["customer_id"], body["service_id"]

    with tenant_scope(conn, tenant_id):
        customer_row = conn.execute(
            "SELECT id FROM customers WHERE tenant_id = %s AND id = %s", (tenant_id, customer_id)
        ).fetchone()
        if customer_row is None:
            return {"statusCode": 400, "body": json.dumps({"error": "unknown customer"})}

        service_row = conn.execute(
            "SELECT duration_min, buffer_min FROM services WHERE tenant_id = %s AND id = %s AND active = true",
            (tenant_id, service_id),
        ).fetchone()
        if service_row is None:
            return {"statusCode": 400, "body": json.dumps({"error": "unknown or inactive service"})}
        duration_min, buffer_min = service_row
        ends_dt = starts_dt + timedelta(minutes=duration_min + buffer_min)

        # Snapshot the studio address onto the booking at confirmation, so
        # moving studio never rewrites history (ADDRESS_CHANGE.md section 7).
        # Null when the studio has no address yet.
        addr_row = conn.execute(
            "SELECT addr_street, addr_zip, addr_city FROM tenants WHERE id = %s", (tenant_id,)
        ).fetchone()
        addr_snapshot = format_address_line(*addr_row) or None if addr_row else None

        booking_row = conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, starts_at, ends_at, state, addr, "
            "state_history, created_by) VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, 'confirmed', %s, %s, 'provider') "
            "RETURNING id",
            (
                tenant_id,
                customer_id,
                service_id,
                starts_dt,
                ends_dt,
                addr_snapshot,
                Jsonb([{"state": "confirmed", "at": datetime.now(timezone.utc).isoformat(), "actor": "provider"}]),
            ),
        ).fetchone()
        detail = fetch_booking_detail(conn, tenant_id, str(booking_row[0]))
        write_audit_log(
            conn, tenant_id, "provider", "booking_created", "booking", detail["booking_id"], after={"state": "confirmed"}
        )

    notif_sender(tenant_id, "booking_created", {"booking_id": detail["booking_id"]})
    return {"statusCode": 201, "body": json.dumps(detail)}


def handle_update_booking_request(conn: psycopg.Connection, notif_sender: NotifSender, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _BOOKING_DETAIL_PATTERN.match(path)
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

    if "state" in body and body["state"] not in _MANUAL_UPDATE_STATES:
        allowed = "' or '".join(sorted(_MANUAL_UPDATE_STATES))
        return {"statusCode": 400, "body": json.dumps({"error": f"state may only be set to '{allowed}'"})}
    if "starts_at" not in body and "state" not in body:
        return {"statusCode": 400, "body": json.dumps({"error": "no updatable fields provided"})}

    booking_id = match.group("booking_id")

    with tenant_scope(conn, tenant_id):
        existing = conn.execute(
            "SELECT service_id, state_history, starts_at, state FROM bookings WHERE tenant_id = %s AND id = %s",
            (tenant_id, booking_id),
        ).fetchone()
        if existing is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        service_id, state_history, before_starts_at, before_state = existing
        history = list(state_history or [])
        before = {"starts_at": before_starts_at.isoformat(), "state": before_state}

        if "starts_at" in body:
            try:
                starts_dt = datetime.fromisoformat(body["starts_at"])
            except ValueError:
                return {"statusCode": 400, "body": json.dumps({"error": "starts_at must be ISO 8601"})}
            if starts_dt.tzinfo is None:
                return {"statusCode": 400, "body": json.dumps({"error": "starts_at must be timezone-aware"})}
            starts_dt = starts_dt.astimezone(timezone.utc)

            duration_min, buffer_min = conn.execute(
                "SELECT duration_min, buffer_min FROM services WHERE tenant_id = %s AND id = %s",
                (tenant_id, service_id),
            ).fetchone()
            ends_dt = starts_dt + timedelta(minutes=duration_min + buffer_min)
            conn.execute(
                "UPDATE bookings SET starts_at = %s, ends_at = %s WHERE tenant_id = %s AND id = %s",
                (starts_dt, ends_dt, tenant_id, booking_id),
            )

        if "state" in body:
            new_state = body["state"]
            history.append(
                {"state": new_state, "at": datetime.now(timezone.utc).isoformat(), "actor": "provider"}
            )
            conn.execute(
                "UPDATE bookings SET state = %s, state_history = %s WHERE tenant_id = %s AND id = %s",
                (new_state, Jsonb(history), tenant_id, booking_id),
            )

        detail = fetch_booking_detail(conn, tenant_id, booking_id)
        write_audit_log(
            conn,
            tenant_id,
            "provider",
            "booking_updated",
            "booking",
            booking_id,
            before=before,
            after={"starts_at": detail["starts_at"], "state": detail["state"]},
        )

    notif_sender(tenant_id, "booking_updated", {"booking_id": booking_id})
    return {"statusCode": 200, "body": json.dumps(detail)}
