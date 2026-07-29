"""Entrypoint importability + DB-backed end-to-end relaunch decision.

The DB tests seed a real wa_sessions row and drive process_stop_event
with a fake relauncher (no ECS call), asserting the row is (or is not)
rewritten. They skip without TEST_DATABASE_URL.
"""
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from worker_supervisor.handler import handler, lambda_handler
from worker_supervisor.supervisor import process_stop_event

CURRENT_ARN = "arn:aws:ecs:eu-west-1:123456789012:task/rdv-workers-dev/current"
NEW_ARN = "arn:aws:ecs:eu-west-1:123456789012:task/rdv-workers-dev/relaunched"


def test_entrypoints_are_callable_and_aliased():
    assert callable(handler)
    assert callable(lambda_handler)
    # Docker CMD (worker_supervisor.handler.handler) and the descriptive
    # name must be the very same callable.
    assert handler is lambda_handler


def _event(stop_code="EssentialContainerExited", task_arn=CURRENT_ARN, tenant_id=None):
    return {
        "detail-type": "ECS Task State Change",
        "source": "aws.ecs",
        "detail": {
            "clusterArn": "arn:aws:ecs:eu-west-1:123456789012:cluster/rdv-workers-dev",
            "taskArn": task_arn,
            "lastStatus": "STOPPED",
            "stopCode": stop_code,
            "group": "family:rdv-baileys-worker-dev",
            "overrides": {
                "containerOverrides": [
                    {"name": "baileys-worker", "environment": [{"name": "TENANT_ID", "value": tenant_id}]}
                ]
            },
        },
    }


def _seed(conn, tenant_id, *, worker_task_id, status, launched_seconds_ago):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
        conn.execute(
            "INSERT INTO wa_sessions (tenant_id, worker_task_id, status, link_launched_at) "
            "VALUES (%s, %s, %s, now() - make_interval(secs => %s))",
            (tenant_id, worker_task_id, status, launched_seconds_ago),
        )


def _read_session(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT worker_task_id, status, EXTRACT(EPOCH FROM (now() - link_launched_at)) "
            "FROM wa_sessions WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchone()


def test_relaunches_a_dead_linked_worker_and_restamps_row(db_conn):
    tenant_id = str(uuid.uuid4())
    _seed(db_conn, tenant_id, worker_task_id=CURRENT_ARN, status="linked", launched_seconds_ago=3600)

    calls = []

    def fake_relaunch(tid):
        calls.append(tid)
        return NEW_ARN

    result = process_stop_event(db_conn, _event(tenant_id=tenant_id), fake_relaunch)

    assert result["action"] == "relaunched"
    assert calls == [tenant_id]
    task_id, status, seconds_since_launch = _read_session(db_conn, tenant_id)
    assert task_id == NEW_ARN
    assert status == "connecting"
    assert seconds_since_launch < 60  # link_launched_at just restamped


def test_superseded_task_does_not_relaunch_or_touch_row(db_conn):
    tenant_id = str(uuid.uuid4())
    # Recorded worker is a NEWER arn; the event is for an already-replaced one.
    _seed(db_conn, tenant_id, worker_task_id=CURRENT_ARN, status="linked", launched_seconds_ago=3600)

    def fake_relaunch(_tid):
        raise AssertionError("must not relaunch a superseded task")

    result = process_stop_event(
        db_conn, _event(task_arn="arn:aws:ecs:eu-west-1:123456789012:task/rdv-workers-dev/old", tenant_id=tenant_id), fake_relaunch
    )

    assert result["action"] == "skipped"
    assert result["reason"] == "superseded_task"
    task_id, status, _ = _read_session(db_conn, tenant_id)
    assert task_id == CURRENT_ARN  # unchanged
    assert status == "linked"


def test_recent_launch_is_crash_loop_guarded(db_conn):
    tenant_id = str(uuid.uuid4())
    _seed(db_conn, tenant_id, worker_task_id=CURRENT_ARN, status="connecting", launched_seconds_ago=5)

    def fake_relaunch(_tid):
        raise AssertionError("must not relaunch within the crash-loop window")

    result = process_stop_event(db_conn, _event(tenant_id=tenant_id), fake_relaunch)

    assert result["action"] == "skipped"
    assert result["reason"] == "crash_loop_guard"
    task_id, _, _ = _read_session(db_conn, tenant_id)
    assert task_id == CURRENT_ARN  # unchanged
