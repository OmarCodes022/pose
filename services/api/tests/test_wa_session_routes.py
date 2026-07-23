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
        "pairing_code_created_at": None,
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


def _noop_stop(_task_arn):
    pass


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
        _noop_stop,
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
        _noop_stop,
        {
            "path": "/wa-session/link",
            "httpMethod": "POST",
            "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}},
            "body": json.dumps({"phone_number": "+33600000001"}),
        },
    )

    assert result["statusCode"] == 202
    assert launched == [(str(tenant_id), "+33600000001")]
    # The number is persisted on the session so a later refresh (or a
    # screen reopen that lost local state) re-mints for the SAME number
    # instead of silently falling back to QR.
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT phone_number, link_launched_at FROM wa_sessions WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchone()
    assert row[0] == "+33600000001"
    assert row[1] is not None


def test_handle_create_wa_session_link_request_relaunch_overwrites_existing_row(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_session(db_conn, tenant_id, status="disconnected")

    handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/new-task",
        _noop_stop,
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
        _noop_stop,
        {"path": "/wa-session/link", "httpMethod": "POST", "requestContext": {"authorizer": {"claims": {"sub": "no-such-sub"}}}, "body": None},
    )

    assert result["statusCode"] == 403


def _link_event(cognito_sub, body=None):
    return {
        "path": "/wa-session/link",
        "httpMethod": "POST",
        "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}},
        "body": body,
    }


def test_handle_create_wa_session_link_request_stops_existing_worker_before_relaunch(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    # A linked (or silently-dead-but-linked) session with a worker task
    # recorded: re-linking must stop that worker before launching a new one.
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, last_seen_at) VALUES (%s, %s, 'linked', now())",
            (tenant_id, "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/old-task"),
        )
    stopped = []

    result = handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/new-task",
        lambda task_arn: stopped.append(task_arn),
        _link_event(cognito_sub),
    )

    assert result["statusCode"] == 202
    # The previously-recorded worker is stopped before the new one is recorded.
    assert stopped == ["arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/old-task"]
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT worker_task_id FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()
    assert row == ("arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/new-task",)


def test_handle_create_wa_session_link_request_first_link_stops_nothing(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    stopped = []

    handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/first-task",
        lambda task_arn: stopped.append(task_arn),
        _link_event(cognito_sub),
    )

    assert stopped == []


def test_handle_create_wa_session_link_request_rejects_invalid_phone_number(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    launched = []

    result = handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: launched.append(phone_number) or "unused",
        _noop_stop,
        _link_event(cognito_sub, body=json.dumps({"phone_number": "0612345678"})),
    )

    assert result["statusCode"] == 400
    assert "international format" in json.loads(result["body"])["error"]
    # No worker is launched for a malformed number.
    assert launched == []


def test_handle_create_wa_session_link_request_rejects_rapid_relink_while_in_progress(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    # A link that was just launched (status connecting, launched moments ago).
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, link_launched_at) "
            "VALUES (%s, %s, 'connecting', now())",
            (tenant_id, "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/in-flight"),
        )
    launched = []
    stopped = []

    result = handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: launched.append(t) or "arn:new",
        lambda task_arn: stopped.append(task_arn),
        _link_event(cognito_sub),
    )

    assert result["statusCode"] == 429
    # The in-flight attempt is left untouched: no new worker, no stop.
    assert launched == []
    assert stopped == []


def test_handle_create_wa_session_link_request_allows_relink_once_cooldown_passes(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    # A connecting session whose worker went quiet: link_launched_at aged
    # past the cooldown, so a fresh link is allowed (the stuck worker
    # replaced). Keying on link_launched_at (not updated_at) is the fix:
    # the worker bumps updated_at constantly, which used to keep the
    # cooldown perpetually hot and 429 every legitimate retry.
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, link_launched_at) "
            "VALUES (%s, %s, 'connecting', now() - interval '5 minutes')",
            (tenant_id, "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/stuck"),
        )
    stopped = []

    result = handle_create_wa_session_link_request(
        db_conn,
        lambda t, phone_number: "arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/fresh",
        lambda task_arn: stopped.append(task_arn),
        _link_event(cognito_sub),
    )

    assert result["statusCode"] == 202
    assert stopped == ["arn:aws:ecs:eu-west-3:111111111111:task/rdv-workers-test/stuck"]


def test_handle_create_wa_session_link_request_returns_502_when_launch_fails(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    def failing_launch(t, phone_number):
        raise RuntimeError("ECS RunTask throttled")

    result = handle_create_wa_session_link_request(
        db_conn,
        failing_launch,
        _noop_stop,
        _link_event(cognito_sub),
    )

    assert result["statusCode"] == 502
    assert "try again" in json.loads(result["body"])["error"].lower()
    # Nothing was recorded, since the launch never produced a task.
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute("SELECT status FROM wa_sessions WHERE tenant_id = %s", (tenant_id,)).fetchone()
    assert row is None
