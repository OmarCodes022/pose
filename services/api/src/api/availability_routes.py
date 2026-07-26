"""Horaires: weekly availability template + exceptions (SPEC.md
section 3.2, section 10.5 Settings - also referenced from the
Calendar section 10.4, but deliberately built once here rather than
twice). Rules and exceptions have no downstream foreign-key
references (unlike services/bookings), so edits are real
delete/create, not soft-delete toggles.
"""
from __future__ import annotations

import json
import re
from datetime import date, time
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

_RULE_DETAIL_PATTERN = re.compile(r"^/availability/rules/(?P<rule_id>[^/]+)$")
_EXCEPTION_DETAIL_PATTERN = re.compile(r"^/availability/exceptions/(?P<exception_id>[^/]+)$")

_RULE_FIELDS = {"weekday", "start_time", "end_time", "service_id"}
_EXCEPTION_FIELDS = {"name", "date_from", "date_to", "kind", "intervals"}


def _serialize_rule(rule_id: Any, weekday: int, start_time: time, end_time: time, service_id: Any) -> dict[str, Any]:
    return {
        "rule_id": str(rule_id),
        "weekday": weekday,
        "start_time": start_time.isoformat(),
        "end_time": end_time.isoformat(),
        "service_id": str(service_id) if service_id else None,
    }


def _serialize_exception(
    exception_id: Any, name: str | None, date_from: date, date_to: date, kind: str, intervals: Any
) -> dict[str, Any]:
    return {
        "exception_id": str(exception_id),
        "name": name,
        "date_from": date_from.isoformat(),
        "date_to": date_to.isoformat(),
        "kind": kind,
        "intervals": intervals,
    }


def fetch_availability(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any]:
    rule_rows = conn.execute(
        "SELECT id, weekday, start_time, end_time, service_id FROM availability_rules "
        "WHERE tenant_id = %s ORDER BY weekday, start_time",
        (tenant_id,),
    ).fetchall()
    exception_rows = conn.execute(
        "SELECT id, name, date_from, date_to, kind, intervals FROM availability_exceptions "
        "WHERE tenant_id = %s ORDER BY date_from",
        (tenant_id,),
    ).fetchall()
    return {
        "weekly_rules": [_serialize_rule(*row) for row in rule_rows],
        "exceptions": [_serialize_exception(*row) for row in exception_rows],
    }


def handle_get_availability_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        availability = fetch_availability(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(availability)}


def handle_create_rule_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    missing = {"weekday", "start_time", "end_time"} - body.keys()
    if missing:
        return {"statusCode": 400, "body": json.dumps({"error": f"missing required fields: {sorted(missing)}"})}

    try:
        start_time = time.fromisoformat(body["start_time"])
        end_time = time.fromisoformat(body["end_time"])
    except ValueError:
        return {"statusCode": 400, "body": json.dumps({"error": "start_time/end_time must be HH:MM or HH:MM:SS"})}

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "INSERT INTO availability_rules (id, tenant_id, weekday, start_time, end_time, service_id) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s) "
            "RETURNING id, weekday, start_time, end_time, service_id",
            (tenant_id, body["weekday"], start_time, end_time, body.get("service_id")),
        ).fetchone()

    return {"statusCode": 201, "body": json.dumps(_serialize_rule(*row))}


def handle_update_rule_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _RULE_DETAIL_PATTERN.match(path)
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

    updates = {field: body[field] for field in _RULE_FIELDS if field in body}
    if not updates:
        return {"statusCode": 400, "body": json.dumps({"error": "no updatable fields provided"})}

    for field in ("start_time", "end_time"):
        if field in updates:
            try:
                updates[field] = time.fromisoformat(updates[field])
            except ValueError:
                return {"statusCode": 400, "body": json.dumps({"error": f"{field} must be HH:MM or HH:MM:SS"})}

    rule_id = match.group("rule_id")
    assignments = ", ".join(f"{field} = %s" for field in updates)

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            f"UPDATE availability_rules SET {assignments} WHERE tenant_id = %s AND id = %s "
            "RETURNING id, weekday, start_time, end_time, service_id",
            (*updates.values(), tenant_id, rule_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    return {"statusCode": 200, "body": json.dumps(_serialize_rule(*row))}


def handle_delete_rule_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _RULE_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "DELETE FROM availability_rules WHERE tenant_id = %s AND id = %s RETURNING id",
            (tenant_id, match.group("rule_id")),
        ).fetchone()

    if row is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    return {"statusCode": 204, "body": ""}


def handle_create_exception_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    missing = {"date_from", "date_to", "kind"} - body.keys()
    if missing:
        return {"statusCode": 400, "body": json.dumps({"error": f"missing required fields: {sorted(missing)}"})}
    if body["kind"] not in ("closed", "modified"):
        return {"statusCode": 400, "body": json.dumps({"error": "kind must be 'closed' or 'modified'"})}

    try:
        date_from = date.fromisoformat(body["date_from"])
        date_to = date.fromisoformat(body["date_to"])
    except ValueError:
        return {"statusCode": 400, "body": json.dumps({"error": "date_from/date_to must be YYYY-MM-DD"})}

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "INSERT INTO availability_exceptions (id, tenant_id, name, date_from, date_to, kind, intervals) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s) "
            "RETURNING id, name, date_from, date_to, kind, intervals",
            (tenant_id, body.get("name"), date_from, date_to, body["kind"], Jsonb(body.get("intervals"))),
        ).fetchone()

    return {"statusCode": 201, "body": json.dumps(_serialize_exception(*row))}


def handle_update_exception_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _EXCEPTION_DETAIL_PATTERN.match(path)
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

    updates = {field: body[field] for field in _EXCEPTION_FIELDS if field in body}
    if not updates:
        return {"statusCode": 400, "body": json.dumps({"error": "no updatable fields provided"})}
    if "kind" in updates and updates["kind"] not in ("closed", "modified"):
        return {"statusCode": 400, "body": json.dumps({"error": "kind must be 'closed' or 'modified'"})}

    for field in ("date_from", "date_to"):
        if field in updates:
            try:
                updates[field] = date.fromisoformat(updates[field])
            except ValueError:
                return {"statusCode": 400, "body": json.dumps({"error": f"{field} must be YYYY-MM-DD"})}

    exception_id = match.group("exception_id")
    assignments = ", ".join(f"{field} = %s" for field in updates)
    values = [Jsonb(value) if field == "intervals" else value for field, value in updates.items()]

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            f"UPDATE availability_exceptions SET {assignments} WHERE tenant_id = %s AND id = %s "
            "RETURNING id, name, date_from, date_to, kind, intervals",
            (*values, tenant_id, exception_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    return {"statusCode": 200, "body": json.dumps(_serialize_exception(*row))}


def handle_delete_exception_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _EXCEPTION_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "DELETE FROM availability_exceptions WHERE tenant_id = %s AND id = %s RETURNING id",
            (tenant_id, match.group("exception_id")),
        ).fetchone()

    if row is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
    return {"statusCode": 204, "body": ""}
