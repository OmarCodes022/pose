import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.service_routes import handle_list_services_request, list_services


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


def _event(cognito_sub, path="/services"):
    return {"path": path, "httpMethod": "GET", "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}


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
