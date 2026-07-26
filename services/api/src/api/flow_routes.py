"""Flow editor (SPEC.md section 4.1 / 10.5 Settings): reorder, edit,
add, and disable the conversation flow steps agent_runner walks
through (context.py's _render_flow_definition, tools.py's
set_captured_data). Disabling a step (enabled=false) is how a
provider removes one from the live flow without losing history - a
completed conversation's completed_steps array stores step keys as
plain text, not a foreign key, so nothing breaks if a step is later
disabled or its fields change.
"""
from __future__ import annotations

import json
import re
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

_STEP_DETAIL_PATTERN = re.compile(r"^/flow-steps/(?P<step_id>[^/]+)$")

_PATCHABLE_FIELDS = {"key", "goal", "instructions", "required", "data_captured", "enabled", "order"}
_JSONB_FIELDS = {"instructions", "data_captured"}


def _serialize_step(
    step_id: Any, order: int, key: str, goal: str | None, instructions: Any, required: bool, data_captured: Any, enabled: bool
) -> dict[str, Any]:
    return {
        "step_id": str(step_id),
        "order": order,
        "key": key,
        "goal": goal,
        "instructions": instructions or {},
        "required": required,
        "data_captured": list(data_captured or []),
        "enabled": enabled,
    }


def list_flow_steps(conn: psycopg.Connection, tenant_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        'SELECT id, "order", key, goal, instructions, required, data_captured, enabled '
        'FROM flow_steps WHERE tenant_id = %s ORDER BY "order"',
        (tenant_id,),
    ).fetchall()
    return [_serialize_step(*row) for row in rows]


def handle_list_flow_steps_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        steps = list_flow_steps(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps({"steps": steps})}


def handle_create_flow_step_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    if "key" not in body:
        return {"statusCode": 400, "body": json.dumps({"error": "missing required field: key"})}

    with tenant_scope(conn, tenant_id):
        if "order" in body:
            order = body["order"]
        else:
            max_row = conn.execute('SELECT MAX("order") FROM flow_steps WHERE tenant_id = %s', (tenant_id,)).fetchone()
            order = (max_row[0] or 0) + 1

        step_row = conn.execute(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, goal, instructions, required, data_captured, enabled) '
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s, true) "
            'RETURNING id, "order", key, goal, instructions, required, data_captured, enabled',
            (
                tenant_id,
                order,
                body["key"],
                body.get("goal"),
                Jsonb(body.get("instructions") or {}),
                body.get("required", True),
                Jsonb(body.get("data_captured") or []),
            ),
        ).fetchone()

    return {"statusCode": 201, "body": json.dumps(_serialize_step(*step_row))}


def handle_update_flow_step_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _STEP_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    updates = {field: body[field] for field in _PATCHABLE_FIELDS if field in body}
    if not updates:
        return {"statusCode": 400, "body": json.dumps({"error": "no updatable fields provided"})}

    step_id = match.group("step_id")
    # "order" is a reserved word - quote the column, not the placeholder.
    assignments = ", ".join('"order" = %s' if field == "order" else f"{field} = %s" for field in updates)
    values = [Jsonb(value) if field in _JSONB_FIELDS else value for field, value in updates.items()]

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            f'UPDATE flow_steps SET {assignments} WHERE tenant_id = %s AND id = %s '
            'RETURNING id, "order", key, goal, instructions, required, data_captured, enabled',
            (*values, tenant_id, step_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    return {"statusCode": 200, "body": json.dumps(_serialize_step(*row))}


def handle_delete_flow_step_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    """Delete a conversation-flow step outright (not just disable it)."""
    path = event.get("path") or event.get("rawPath") or ""
    match = _STEP_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    step_id = match.group("step_id")
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "DELETE FROM flow_steps WHERE tenant_id = %s AND id = %s RETURNING id",
            (tenant_id, step_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    return {"statusCode": 204, "body": ""}
