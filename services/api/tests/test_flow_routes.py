import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.flow_routes import (
    handle_create_flow_step_request,
    handle_list_flow_steps_request,
    handle_update_flow_step_request,
    list_flow_steps,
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


def _seed_step(conn, tenant_id, order, key, goal="Greet", required=True, enabled=True, instructions=None, data_captured=None):
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, goal, instructions, required, data_captured, enabled) '
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (tenant_id, order, key, goal, Jsonb(instructions or {}), required, Jsonb(data_captured or []), enabled),
        ).fetchone()
    return row[0]


def _event(cognito_sub, path="/flow-steps", method="GET", body=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_list_flow_steps_returns_all_steps_ordered_including_disabled(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_step(db_conn, tenant_id, 2, "schedule")
    _seed_step(db_conn, tenant_id, 1, "greeting")
    _seed_step(db_conn, tenant_id, 3, "collect_details", enabled=False)

    with tenant_scope(db_conn, tenant_id):
        steps = list_flow_steps(db_conn, str(tenant_id))

    assert [s["key"] for s in steps] == ["greeting", "schedule", "collect_details"]
    assert steps[2]["enabled"] is False


def test_list_flow_steps_only_returns_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_step(db_conn, tenant_id, 1, "mine")
    _seed_step(db_conn, other_tenant_id, 1, "not_mine")

    with tenant_scope(db_conn, tenant_id):
        steps = list_flow_steps(db_conn, str(tenant_id))

    assert [s["key"] for s in steps] == ["mine"]


def test_handle_list_flow_steps_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_step(db_conn, tenant_id, 1, "greeting")

    result = handle_list_flow_steps_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert len(body["steps"]) == 1


def test_handle_create_flow_step_request_appends_at_the_end_by_default(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_step(db_conn, tenant_id, 1, "greeting")
    _seed_step(db_conn, tenant_id, 2, "schedule")

    result = handle_create_flow_step_request(
        db_conn,
        _event(
            cognito_sub,
            method="POST",
            body=json.dumps(
                {
                    "key": "ask_pet_type",
                    "goal": "Ask about the pet",
                    "instructions": {"fr": "Demandez le type d animal"},
                    "required": False,
                    "data_captured": ["pet_type"],
                }
            ),
        ),
    )

    assert result["statusCode"] == 201
    body = json.loads(result["body"])
    assert body["key"] == "ask_pet_type"
    assert body["order"] == 3
    assert body["required"] is False
    assert body["data_captured"] == ["pet_type"]
    assert body["enabled"] is True


def test_handle_create_flow_step_request_rejects_missing_key(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_flow_step_request(db_conn, _event(cognito_sub, method="POST", body=json.dumps({"goal": "x"})))

    assert result["statusCode"] == 400


def test_handle_update_flow_step_request_disables_a_step(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    step_id = _seed_step(db_conn, tenant_id, 1, "greeting")

    result = handle_update_flow_step_request(
        db_conn, _event(cognito_sub, f"/flow-steps/{step_id}", method="PATCH", body=json.dumps({"enabled": False}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["enabled"] is False


def test_handle_update_flow_step_request_reorders_via_order_field(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    step_id = _seed_step(db_conn, tenant_id, 1, "greeting")

    result = handle_update_flow_step_request(
        db_conn, _event(cognito_sub, f"/flow-steps/{step_id}", method="PATCH", body=json.dumps({"order": 5}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["order"] == 5


def test_handle_update_flow_step_request_updates_instructions(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    step_id = _seed_step(db_conn, tenant_id, 1, "greeting")

    result = handle_update_flow_step_request(
        db_conn,
        _event(
            cognito_sub,
            f"/flow-steps/{step_id}",
            method="PATCH",
            body=json.dumps({"instructions": {"fr": "Bonjour !", "en": "Hello!"}}),
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["instructions"] == {"fr": "Bonjour !", "en": "Hello!"}


def test_handle_update_flow_step_request_404_for_another_tenant_step(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_step_id = _seed_step(db_conn, other_tenant_id, 1, "not_mine")

    result = handle_update_flow_step_request(
        db_conn, _event(cognito_sub, f"/flow-steps/{other_step_id}", method="PATCH", body=json.dumps({"enabled": False}))
    )

    assert result["statusCode"] == 404


def test_handle_update_flow_step_request_rejects_empty_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    step_id = _seed_step(db_conn, tenant_id, 1, "greeting")

    result = handle_update_flow_step_request(db_conn, _event(cognito_sub, f"/flow-steps/{step_id}", method="PATCH", body="{}"))

    assert result["statusCode"] == 400
