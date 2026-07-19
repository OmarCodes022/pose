import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.wa_session_routes import fetch_wa_session_status, handle_get_wa_session_request


def _seed_tenant(conn, tenant_id):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _seed_session(conn, tenant_id, status="linked", phone_number="+33600000001"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO wa_sessions (tenant_id, phone_number, status, last_seen_at) VALUES (%s, %s, %s, now())",
            (tenant_id, phone_number, status),
        )


def _event(cognito_sub, path="/wa-session"):
    return {"path": path, "httpMethod": "GET", "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}


def test_fetch_wa_session_status_returns_nulls_when_never_linked(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        status = fetch_wa_session_status(db_conn, str(tenant_id))

    assert status == {"phone_number": None, "status": None, "last_seen_at": None}


def test_fetch_wa_session_status_returns_the_real_session(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_session(db_conn, tenant_id, status="linked", phone_number="+33600000001")

    with tenant_scope(db_conn, tenant_id):
        status = fetch_wa_session_status(db_conn, str(tenant_id))

    assert status["phone_number"] == "+33600000001"
    assert status["status"] == "linked"
    assert status["last_seen_at"] is not None


def test_fetch_wa_session_status_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_session(db_conn, other_tenant_id, status="linked", phone_number="+33600000002")

    with tenant_scope(db_conn, tenant_id):
        status = fetch_wa_session_status(db_conn, str(tenant_id))

    assert status["status"] is None


def test_handle_get_wa_session_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_session(db_conn, tenant_id, status="disconnected")

    result = handle_get_wa_session_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["status"] == "disconnected"


def test_handle_get_wa_session_request_rejects_unlinked_user(db_conn):
    result = handle_get_wa_session_request(db_conn, _event("no-such-sub"))

    assert result["statusCode"] == 403
