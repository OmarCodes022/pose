import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from booking_sweeper.sweep import sweep_all_tenants, sweep_tenant


def _seed_tenant(conn, tenant_id, confirmation_window_min=45, approval_timeout_min=15, approval_timeout_behavior="hold", status="active"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, "
            "confirmation_window_min, approval_timeout_min, approval_timeout_behavior, status) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s, %s, %s, %s)",
            (tenant_id, Jsonb(["fr"]), confirmation_window_min, approval_timeout_min, approval_timeout_behavior, status),
        )


def _seed_service(conn, tenant_id, service_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) "
            "VALUES (%s, %s, %s, 60, 0, true)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage", "desc": "d"}})),
        )


def _seed_customer(conn, tenant_id, customer_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )


def _seed_booking(conn, tenant_id, booking_id, customer_id, service_id, state, starts_at, updated_at=None):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, starts_at, ends_at, state, "
            "state_history, created_by, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'agent', %s)",
            (
                booking_id,
                tenant_id,
                customer_id,
                service_id,
                starts_at,
                starts_at + timedelta(hours=1),
                state,
                Jsonb([]),
                updated_at or datetime.now(timezone.utc),
            ),
        )


def _booking_state(conn, tenant_id, booking_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT state FROM bookings WHERE tenant_id = %s AND id = %s", (tenant_id, booking_id)
        ).fetchone()[0]


def _seed_full(conn, confirmation_window_min=45, approval_timeout_min=15, approval_timeout_behavior="hold"):
    ids = {k: uuid.uuid4() for k in ("tenant_id", "service_id", "customer_id", "booking_id")}
    _seed_tenant(conn, ids["tenant_id"], confirmation_window_min, approval_timeout_min, approval_timeout_behavior)
    _seed_service(conn, ids["tenant_id"], ids["service_id"])
    _seed_customer(conn, ids["tenant_id"], ids["customer_id"])
    return ids


def test_tentative_enters_awaiting_confirmation_within_window(db_conn):
    ids = _seed_full(db_conn, confirmation_window_min=45)
    now = datetime.now(timezone.utc)
    _seed_booking(db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"], "tentative", now + timedelta(minutes=30))

    sweep_tenant(db_conn, str(ids["tenant_id"]), now)

    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "awaiting_customer_confirmation"


def test_tentative_outside_window_stays_tentative(db_conn):
    ids = _seed_full(db_conn, confirmation_window_min=45)
    now = datetime.now(timezone.utc)
    _seed_booking(db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"], "tentative", now + timedelta(minutes=60))

    sweep_tenant(db_conn, str(ids["tenant_id"]), now)

    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "tentative"


def test_awaiting_confirmation_expires_at_appointment_time(db_conn):
    ids = _seed_full(db_conn)
    now = datetime.now(timezone.utc)
    _seed_booking(
        db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"],
        "awaiting_customer_confirmation", now - timedelta(minutes=1),
    )

    events = sweep_tenant(db_conn, str(ids["tenant_id"]), now)

    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "expired"
    assert [e.event for e in events] == ["booking_expired"]

    with tenant_scope(db_conn, ids["tenant_id"]):
        expired_count = db_conn.execute(
            "SELECT expired_count FROM customers WHERE tenant_id = %s AND id = %s", (ids["tenant_id"], ids["customer_id"])
        ).fetchone()[0]
    assert expired_count == 1


def test_confirmation_pending_approval_hold_sends_reminder_once(db_conn):
    ids = _seed_full(db_conn, approval_timeout_min=15, approval_timeout_behavior="hold")
    now = datetime.now(timezone.utc)
    entered_at = now - timedelta(minutes=15, seconds=30)
    _seed_booking(
        db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"],
        "confirmation_pending_approval", now + timedelta(hours=2), updated_at=entered_at,
    )

    first_tick = sweep_tenant(db_conn, str(ids["tenant_id"]), now)
    assert [e.event for e in first_tick] == ["approval_timeout_reminder"]
    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "confirmation_pending_approval"

    second_tick = sweep_tenant(db_conn, str(ids["tenant_id"]), now + timedelta(minutes=1))
    assert second_tick == []


def test_confirmation_pending_approval_auto_approve_confirms_booking(db_conn):
    ids = _seed_full(db_conn, approval_timeout_min=15, approval_timeout_behavior="auto_approve")
    now = datetime.now(timezone.utc)
    entered_at = now - timedelta(minutes=15, seconds=30)
    _seed_booking(
        db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"],
        "confirmation_pending_approval", now + timedelta(hours=2), updated_at=entered_at,
    )

    events = sweep_tenant(db_conn, str(ids["tenant_id"]), now)

    assert [e.event for e in events] == ["approval_auto_approved"]
    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "confirmed"


def test_sweep_all_tenants_processes_each_tenant_in_isolation(db_conn):
    now = datetime.now(timezone.utc)
    ids_a = _seed_full(db_conn)
    ids_b = _seed_full(db_conn)
    _seed_booking(
        db_conn, ids_a["tenant_id"], ids_a["booking_id"], ids_a["customer_id"], ids_a["service_id"],
        "awaiting_customer_confirmation", now - timedelta(minutes=1),
    )
    _seed_booking(
        db_conn, ids_b["tenant_id"], ids_b["booking_id"], ids_b["customer_id"], ids_b["service_id"],
        "awaiting_customer_confirmation", now - timedelta(minutes=1),
    )

    events = sweep_all_tenants(db_conn, now)

    # sweep_all_tenants necessarily sees every active tenant in the database
    # (that is its job), and tenant_scope() commits rather than rolling
    # back (see conftest.py), so leftover rows from earlier tests in this
    # same throwaway database can legitimately also produce events here.
    # Assert this test's own two tenants are present, not that nothing else is.
    tenant_ids_notified = {e.tenant_id for e in events}
    assert {str(ids_a["tenant_id"]), str(ids_b["tenant_id"])} <= tenant_ids_notified
    assert _booking_state(db_conn, ids_a["tenant_id"], ids_a["booking_id"]) == "expired"
    assert _booking_state(db_conn, ids_b["tenant_id"], ids_b["booking_id"]) == "expired"


def test_sweep_all_tenants_skips_inactive_tenants(db_conn):
    now = datetime.now(timezone.utc)
    ids = _seed_full(db_conn)
    with tenant_scope(db_conn, ids["tenant_id"]):
        db_conn.execute("UPDATE tenants SET status = 'suspended' WHERE id = %s", (ids["tenant_id"],))
    _seed_booking(
        db_conn, ids["tenant_id"], ids["booking_id"], ids["customer_id"], ids["service_id"],
        "awaiting_customer_confirmation", now - timedelta(minutes=1),
    )

    events = sweep_all_tenants(db_conn, now)

    # Same leakage caveat as above: assert nothing fired for *this*
    # suspended tenant's booking specifically, not that events is empty.
    assert not any(e.payload.get("booking_id") == str(ids["booking_id"]) for e in events)
    assert _booking_state(db_conn, ids["tenant_id"], ids["booking_id"]) == "awaiting_customer_confirmation"
