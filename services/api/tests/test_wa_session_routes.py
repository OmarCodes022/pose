import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.wa_session_routes import fetch_wa_session_status, handle_create_wa_session_link_request, handle_get_wa_session_request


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

    assert status == {
        "phone_number": None,
        "status": None,
        "last_seen_at": None,
        "qr_code": None,
        "pairing_code": None,
    }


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


def test_handle_create_wa_session_link_request_launches_and_records_worker_task_id(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    launched = []

    def launch_worker(t, phone_number):
        launched.append((t, phone_number))
        return "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/abc123"

    result = handle_create_wa_session_link_request(
        db_conn,
        launch_worker,
        {"path": "/wa-session/link", "httpMethod": "POST", "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}, "body": None},
    )

    assert result["statusCode"] == 202
    assert launched == [(str(tenant_id), None)]

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT worker_task_id, status FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()
    assert row == ("arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/abc123", "connecting")


def test_handle_create_wa_session_link_request_passes_phone_number_for_pairing_code_linking(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    launched = []

    def launch_worker(t, phone_number):
        launched.append((t, phone_number))
        return "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/abc123"

    result = handle_create_wa_session_link_request(
        db_conn,
        launch_worker,
        {
            "path": "/wa-session/link",
            "httpMethod": "POST",
            "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}},
            "body": json.dumps({"phone_number": "+33600000001"}),
        },
    )

    assert result["statusCode"] == 202
    assert launched == [(str(tenant_id), "+33600000001")]


def test_handle_create_wa_session_link_request_relaunch_overwrites_existing_row(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_session(db_conn, tenant_id, status="disconnected")

    handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/new-task",
        {
            "path": "/wa-session/link",
            "httpMethod": "POST",
            "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}},
            "body": None,
        },
    )

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT worker_task_id, status, qr_code, pairing_code FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()
    assert row == ("arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/new-task", "connecting", None, None)


def test_handle_create_wa_session_link_request_rejects_unlinked_user(db_conn):
    result = handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "unused",
        {"path": "/wa-session/link", "httpMethod": "POST", "requestContext": {"authorizer": {"claims": {"sub": "no-such-sub"}}}, "body": None},
    )

    assert result["statusCode"] == 403
