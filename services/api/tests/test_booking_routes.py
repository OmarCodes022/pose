import json
import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.booking_routes import (
    fetch_booking_detail,
    handle_create_booking_request,
    handle_get_booking_request,
    handle_list_bookings_request,
    handle_update_booking_request,
    list_bookings,
)


def _noop_notif(tenant_id, event, payload):
    pass


def _seed_tenant(conn, tenant_id, timezone_name="Europe/Paris", default_language="fr"):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, %s, %s, %s)",
            (tenant_id, Jsonb(["fr"]), default_language, timezone_name, cognito_sub),
        )
    return cognito_sub


def _seed_customer(conn, tenant_id, customer_id, display_name="Jamal"):
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, %s)",
            (customer_id, tenant_id, phone_number, display_name),
        )


def _seed_service(conn, tenant_id, service_id, name="Massage", duration_min=60, buffer_min=0, active=True):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) VALUES (%s, %s, %s, %s, %s, %s)",
            (service_id, tenant_id, Jsonb({"fr": {"name": name}}), duration_min, buffer_min, active),
        )


def _seed_booking(conn, tenant_id, customer_id, service_id, starts_at, state="confirmed", conversation_id=None, booking_id=None):
    booking_id = booking_id or uuid.uuid4()
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, state_history, created_by) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'agent')",
            (
                booking_id,
                tenant_id,
                customer_id,
                service_id,
                conversation_id,
                starts_at,
                starts_at + timedelta(hours=1),
                state,
                Jsonb([{"state": state, "at": "2026-01-01T00:00:00Z", "actor": "agent"}]),
            ),
        )
    return booking_id


def _event(cognito_sub, path, method="GET", body=None, query=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    if query is not None:
        event["queryStringParameters"] = query
    return event


def test_list_bookings_returns_bookings_within_range_ordered_by_start(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage")

    in_range_early = datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc)
    in_range_later = datetime(2026, 3, 5, 15, 0, tzinfo=timezone.utc)
    out_of_range = datetime(2026, 3, 10, 9, 0, tzinfo=timezone.utc)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, in_range_later)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, in_range_early)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, out_of_range)

    with tenant_scope(db_conn, tenant_id):
        bookings = list_bookings(db_conn, str(tenant_id), date_from=in_range_early.date(), date_to=in_range_early.date())

    assert len(bookings) == 2
    assert bookings[0]["starts_at"] < bookings[1]["starts_at"]
    assert bookings[0]["customer_name"] == "Jamal"
    assert bookings[0]["service_name"] == "Massage"


def test_list_bookings_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    customer_id = uuid.uuid4()
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    _seed_customer(db_conn, other_tenant_id, other_customer_id)
    service_id = uuid.uuid4()
    other_service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)
    _seed_service(db_conn, other_tenant_id, other_service_id)

    day = datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, day)
    _seed_booking(db_conn, other_tenant_id, other_customer_id, other_service_id, day)

    with tenant_scope(db_conn, tenant_id):
        bookings = list_bookings(db_conn, str(tenant_id), date_from=day.date(), date_to=day.date())

    assert len(bookings) == 1


def test_handle_list_bookings_request_requires_date_params(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_list_bookings_request(db_conn, _event(cognito_sub, "/bookings", query={}))

    assert result["statusCode"] == 400


def test_handle_list_bookings_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)
    day = datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc)
    _seed_booking(db_conn, tenant_id, customer_id, service_id, day)

    result = handle_list_bookings_request(
        db_conn, _event(cognito_sub, "/bookings", query={"date_from": "2026-03-05", "date_to": "2026-03-05"})
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert len(body["bookings"]) == 1


def test_fetch_booking_detail_includes_conversation_id_and_state_history(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id, "Jamal")
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage")
    conversation_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
    booking_id = _seed_booking(
        db_conn,
        tenant_id,
        customer_id,
        service_id,
        datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc),
        conversation_id=conversation_id,
    )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_booking_detail(db_conn, str(tenant_id), str(booking_id))

    assert detail["customer_name"] == "Jamal"
    assert detail["service_name"] == "Massage"
    assert detail["conversation_id"] == str(conversation_id)
    assert len(detail["state_history"]) == 1


def test_fetch_booking_detail_returns_none_for_another_tenant_booking(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, other_tenant_id, other_customer_id)
    other_service_id = uuid.uuid4()
    _seed_service(db_conn, other_tenant_id, other_service_id)
    other_booking_id = _seed_booking(
        db_conn, other_tenant_id, other_customer_id, other_service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc)
    )

    with tenant_scope(db_conn, tenant_id):
        detail = fetch_booking_detail(db_conn, str(tenant_id), str(other_booking_id))

    assert detail is None


def test_handle_get_booking_request_404_for_unknown_booking(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_get_booking_request(db_conn, _event(cognito_sub, f"/bookings/{uuid.uuid4()}"))

    assert result["statusCode"] == 404


def test_handle_create_booking_request_creates_confirmed_booking_with_no_flow_gating(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, duration_min=45, buffer_min=15)

    result = handle_create_booking_request(
        db_conn,
        _noop_notif,
        _event(
            cognito_sub,
            "/bookings",
            method="POST",
            body=json.dumps(
                {
                    "customer_id": str(customer_id),
                    "service_id": str(service_id),
                    "starts_at": "2026-03-05T09:00:00+00:00",
                }
            ),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["state"] == "confirmed"
    starts_at = datetime.fromisoformat(body["starts_at"])
    ends_at = datetime.fromisoformat(body["ends_at"])
    assert (ends_at - starts_at) == timedelta(minutes=60)


def test_handle_create_booking_request_publishes_booking_created(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)

    notified = []
    result = handle_create_booking_request(
        db_conn,
        lambda t, e, p: notified.append((t, e, p)),
        _event(
            cognito_sub,
            "/bookings",
            method="POST",
            body=json.dumps({"customer_id": str(customer_id), "service_id": str(service_id), "starts_at": "2026-03-05T09:00:00+00:00"}),
        ),
    )

    body = json.loads(result["body"])
    assert notified == [(str(tenant_id), "booking_created", {"booking_id": body["booking_id"]})]


def test_handle_create_booking_request_rejects_unknown_service(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)

    result = handle_create_booking_request(
        db_conn,
        _noop_notif,
        _event(
            cognito_sub,
            "/bookings",
            method="POST",
            body=json.dumps(
                {"customer_id": str(customer_id), "service_id": str(uuid.uuid4()), "starts_at": "2026-03-05T09:00:00+00:00"}
            ),
        ),
    )

    assert result["statusCode"] == 400


def test_handle_update_booking_request_reschedules_and_recomputes_ends_at(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, duration_min=30, buffer_min=0)
    booking_id = _seed_booking(db_conn, tenant_id, customer_id, service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc))

    result = handle_update_booking_request(
        db_conn,
        _noop_notif,
        _event(
            cognito_sub, f"/bookings/{booking_id}", method="PATCH", body=json.dumps({"starts_at": "2026-03-06T10:00:00+00:00"})
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert datetime.fromisoformat(body["starts_at"]) == datetime(2026, 3, 6, 10, 0, tzinfo=timezone.utc)
    assert datetime.fromisoformat(body["ends_at"]) == datetime(2026, 3, 6, 10, 30, tzinfo=timezone.utc)


def test_handle_update_booking_request_publishes_booking_updated(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)
    booking_id = _seed_booking(db_conn, tenant_id, customer_id, service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc))

    notified = []
    handle_update_booking_request(
        db_conn,
        lambda t, e, p: notified.append((t, e, p)),
        _event(cognito_sub, f"/bookings/{booking_id}", method="PATCH", body=json.dumps({"state": "cancelled_manual"})),
    )

    assert notified == [(str(tenant_id), "booking_updated", {"booking_id": str(booking_id)})]


def test_handle_update_booking_request_cancels_and_appends_state_history(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)
    booking_id = _seed_booking(db_conn, tenant_id, customer_id, service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc))

    result = handle_update_booking_request(
        db_conn,
        _noop_notif,
        _event(cognito_sub, f"/bookings/{booking_id}", method="PATCH", body=json.dumps({"state": "cancelled_manual"})),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["state"] == "cancelled_manual"
    assert len(body["state_history"]) == 2


def test_handle_update_booking_request_rejects_other_state_values(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    customer_id = uuid.uuid4()
    _seed_customer(db_conn, tenant_id, customer_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id)
    booking_id = _seed_booking(db_conn, tenant_id, customer_id, service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc))

    result = handle_update_booking_request(
        db_conn, _noop_notif, _event(cognito_sub, f"/bookings/{booking_id}", method="PATCH", body=json.dumps({"state": "confirmed"}))
    )

    assert result["statusCode"] == 400


def test_handle_update_booking_request_404_for_another_tenant_booking(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_customer_id = uuid.uuid4()
    _seed_customer(db_conn, other_tenant_id, other_customer_id)
    other_service_id = uuid.uuid4()
    _seed_service(db_conn, other_tenant_id, other_service_id)
    other_booking_id = _seed_booking(
        db_conn, other_tenant_id, other_customer_id, other_service_id, datetime(2026, 3, 5, 9, 0, tzinfo=timezone.utc)
    )

    result = handle_update_booking_request(
        db_conn, _noop_notif, _event(cognito_sub, f"/bookings/{other_booking_id}", method="PATCH", body=json.dumps({"state": "cancelled_manual"}))
    )

    assert result["statusCode"] == 404
