import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.service_routes import (
    fetch_service,
    handle_create_service_request,
    handle_list_services_request,
    handle_update_service_request,
    list_services,
)


def _seed_tenant(conn, tenant_id, default_language="fr"):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, %s, 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), default_language, cognito_sub),
        )
    return cognito_sub


def _seed_service(conn, tenant_id, service_id, name="Massage", duration_min=60, buffer_min=0, active=True, sort_order=None):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active, sort_order) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (service_id, tenant_id, Jsonb({"fr": {"name": name}}), duration_min, buffer_min, active, sort_order),
        )


def _event(cognito_sub, path="/services", method="GET", body=None, query=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    if query is not None:
        event["queryStringParameters"] = query
    return event


def test_list_services_returns_only_active_services_in_default_language(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Massage", sort_order=1)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Retired service", active=False, sort_order=2)

    with tenant_scope(db_conn, tenant_id):
        services = list_services(db_conn, str(tenant_id))

    assert [s["name"] for s in services] == ["Massage"]


def test_list_services_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Mine")
    _seed_service(db_conn, other_tenant_id, uuid.uuid4(), "Not mine")

    with tenant_scope(db_conn, tenant_id):
        services = list_services(db_conn, str(tenant_id))

    assert [s["name"] for s in services] == ["Mine"]


def test_handle_list_services_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Massage")

    result = handle_list_services_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert len(body["services"]) == 1


def test_handle_list_services_request_rejects_unlinked_user(db_conn):
    result = handle_list_services_request(db_conn, _event("no-such-sub"))

    assert result["statusCode"] == 403


def test_handle_list_services_request_include_inactive_returns_all(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Active one", sort_order=1)
    _seed_service(db_conn, tenant_id, uuid.uuid4(), "Retired", active=False, sort_order=2)

    result = handle_list_services_request(db_conn, _event(cognito_sub, query={"include_inactive": "true"}))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert len(body["services"]) == 2


def test_handle_create_service_request_creates_full_record(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_service_request(
        db_conn,
        _event(
            cognito_sub,
            "/services",
            method="POST",
            body=json.dumps(
                {
                    "labels": {"fr": {"name": "Massage suedois", "desc": "60 min"}},
                    "duration_min": 60,
                    "buffer_min": 15,
                    "price_min": 40,
                    "price_max": 60,
                    "ai_notes": "Ask about allergies",
                }
            ),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["name"] == "Massage suedois"
    assert body["duration_min"] == 60
    assert body["buffer_min"] == 15
    assert body["price_min"] == 40.0
    assert body["price_max"] == 60.0
    assert body["ai_notes"] == "Ask about allergies"
    assert body["active"] is True


def test_handle_create_service_request_rejects_missing_required_fields(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_service_request(
        db_conn, _event(cognito_sub, "/services", method="POST", body=json.dumps({"labels": {}}))
    )

    assert result["statusCode"] == 400


def test_handle_update_service_request_updates_provided_fields(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage")

    result = handle_update_service_request(
        db_conn,
        _event(
            cognito_sub,
            f"/services/{service_id}",
            method="PATCH",
            body=json.dumps({"active": False, "price_min": 50}),
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["active"] is False
    assert body["price_min"] == 50.0
    assert body["name"] == "Massage"


def test_handle_update_service_request_can_deactivate_as_soft_delete(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage")

    handle_update_service_request(
        db_conn, _event(cognito_sub, f"/services/{service_id}", method="PATCH", body=json.dumps({"active": False}))
    )

    with tenant_scope(db_conn, tenant_id):
        service = fetch_service(db_conn, str(tenant_id), str(service_id))
    assert service["active"] is False


def test_handle_update_service_request_404_for_another_tenant_service(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_service_id = uuid.uuid4()
    _seed_service(db_conn, other_tenant_id, other_service_id, "Not mine")

    result = handle_update_service_request(
        db_conn, _event(cognito_sub, f"/services/{other_service_id}", method="PATCH", body=json.dumps({"active": False}))
    )

    assert result["statusCode"] == 404


def test_handle_update_service_request_rejects_empty_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    service_id = uuid.uuid4()
    _seed_service(db_conn, tenant_id, service_id, "Massage")

    result = handle_update_service_request(
        db_conn, _event(cognito_sub, f"/services/{service_id}", method="PATCH", body="{}")
    )

    assert result["statusCode"] == 400
