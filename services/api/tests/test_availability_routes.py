import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.availability_routes import (
    fetch_availability,
    handle_create_exception_request,
    handle_create_rule_request,
    handle_delete_exception_request,
    handle_delete_rule_request,
    handle_get_availability_request,
    handle_update_exception_request,
    handle_update_rule_request,
)


def _seed_tenant(conn, tenant_id):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _seed_rule(conn, tenant_id, weekday=0, start_time="09:00", end_time="18:00", service_id=None):
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "INSERT INTO availability_rules (id, tenant_id, weekday, start_time, end_time, service_id) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s) RETURNING id",
            (tenant_id, weekday, start_time, end_time, service_id),
        ).fetchone()
    return row[0]


def _seed_exception(conn, tenant_id, date_from="2026-12-25", date_to="2026-12-25", kind="closed", intervals=None):
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "INSERT INTO availability_exceptions (id, tenant_id, date_from, date_to, kind, intervals) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s) RETURNING id",
            (tenant_id, date_from, date_to, kind, Jsonb(intervals)),
        ).fetchone()
    return row[0]


def _event(cognito_sub, path, method="GET", body=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_fetch_availability_returns_rules_and_exceptions(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_rule(db_conn, tenant_id, weekday=0)
    _seed_exception(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        availability = fetch_availability(db_conn, str(tenant_id))

    assert len(availability["weekly_rules"]) == 1
    assert availability["weekly_rules"][0]["weekday"] == 0
    assert availability["weekly_rules"][0]["start_time"] == "09:00:00"
    assert len(availability["exceptions"]) == 1
    assert availability["exceptions"][0]["kind"] == "closed"


def test_fetch_availability_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_rule(db_conn, tenant_id)
    _seed_rule(db_conn, other_tenant_id)

    with tenant_scope(db_conn, tenant_id):
        availability = fetch_availability(db_conn, str(tenant_id))

    assert len(availability["weekly_rules"]) == 1


def test_handle_get_availability_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_rule(db_conn, tenant_id)

    result = handle_get_availability_request(db_conn, _event(cognito_sub, "/availability"))

    assert result["statusCode"] == 200


def test_handle_create_rule_request_creates_a_rule(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_rule_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/rules",
            method="POST",
            body=json.dumps({"weekday": 2, "start_time": "10:00", "end_time": "17:00"}),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["weekday"] == 2
    assert body["start_time"] == "10:00:00"
    assert body["service_id"] is None


def test_handle_create_rule_request_rejects_invalid_time(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_rule_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/rules",
            method="POST",
            body=json.dumps({"weekday": 2, "start_time": "not-a-time", "end_time": "17:00"}),
        ),
    )

    assert result["statusCode"] == 400


def test_handle_update_rule_request_updates_fields(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    rule_id = _seed_rule(db_conn, tenant_id, weekday=0, start_time="09:00", end_time="18:00")

    result = handle_update_rule_request(
        db_conn,
        _event(cognito_sub, f"/availability/rules/{rule_id}", method="PATCH", body=json.dumps({"start_time": "10:00"})),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["start_time"] == "10:00:00"


def test_handle_update_rule_request_404_for_another_tenant_rule(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_rule_id = _seed_rule(db_conn, other_tenant_id)

    result = handle_update_rule_request(
        db_conn,
        _event(cognito_sub, f"/availability/rules/{other_rule_id}", method="PATCH", body=json.dumps({"weekday": 3})),
    )

    assert result["statusCode"] == 404


def test_handle_delete_rule_request_removes_the_rule(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    rule_id = _seed_rule(db_conn, tenant_id)

    result = handle_delete_rule_request(db_conn, _event(cognito_sub, f"/availability/rules/{rule_id}", method="DELETE"))

    assert result["statusCode"] == 204
    with tenant_scope(db_conn, tenant_id):
        availability = fetch_availability(db_conn, str(tenant_id))
    assert availability["weekly_rules"] == []


def test_handle_delete_rule_request_404_for_unknown_rule(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_delete_rule_request(db_conn, _event(cognito_sub, f"/availability/rules/{uuid.uuid4()}", method="DELETE"))

    assert result["statusCode"] == 404


def test_handle_create_exception_request_creates_a_closed_exception(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_exception_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/exceptions",
            method="POST",
            body=json.dumps({"date_from": "2026-12-25", "date_to": "2026-12-25", "kind": "closed"}),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["kind"] == "closed"
    assert body["date_from"] == "2026-12-25"


def test_handle_create_exception_request_creates_a_modified_exception_with_intervals(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_exception_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/exceptions",
            method="POST",
            body=json.dumps(
                {
                    "date_from": "2026-12-31",
                    "date_to": "2026-12-31",
                    "kind": "modified",
                    "intervals": [{"start": "10:00", "end": "14:00"}],
                }
            ),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["intervals"] == [{"start": "10:00", "end": "14:00"}]


def test_handle_create_exception_request_persists_name(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_exception_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/exceptions",
            method="POST",
            body=json.dumps(
                {"name": "Conges d'ete", "date_from": "2026-08-01", "date_to": "2026-08-15", "kind": "closed"}
            ),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["name"] == "Conges d'ete"


def test_handle_create_exception_request_rejects_invalid_kind(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_exception_request(
        db_conn,
        _event(
            cognito_sub,
            "/availability/exceptions",
            method="POST",
            body=json.dumps({"date_from": "2026-12-25", "date_to": "2026-12-25", "kind": "banana"}),
        ),
    )

    assert result["statusCode"] == 400


def test_handle_update_exception_request_updates_fields(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    exception_id = _seed_exception(db_conn, tenant_id)

    result = handle_update_exception_request(
        db_conn,
        _event(
            cognito_sub, f"/availability/exceptions/{exception_id}", method="PATCH", body=json.dumps({"date_to": "2026-12-26"})
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["date_to"] == "2026-12-26"


def test_handle_delete_exception_request_removes_the_exception(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    exception_id = _seed_exception(db_conn, tenant_id)

    result = handle_delete_exception_request(
        db_conn, _event(cognito_sub, f"/availability/exceptions/{exception_id}", method="DELETE")
    )

    assert result["statusCode"] == 204
    with tenant_scope(db_conn, tenant_id):
        availability = fetch_availability(db_conn, str(tenant_id))
    assert availability["exceptions"] == []


def test_handle_delete_exception_request_404_for_another_tenant_exception(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_exception_id = _seed_exception(db_conn, other_tenant_id)

    result = handle_delete_exception_request(
        db_conn, _event(cognito_sub, f"/availability/exceptions/{other_exception_id}", method="DELETE")
    )

    assert result["statusCode"] == 404
