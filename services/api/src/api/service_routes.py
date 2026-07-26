"""Services list plus CRUD (SPEC.md section 10.5 Settings, and section
10.4's new-booking service picker, which shares this same GET
/services with include_inactive omitted). Deactivating a service
(active=false via PATCH) is how a provider "deletes" one - hard
deletion is not offered since bookings reference service_id and a
provider should never lose their own booking history.
"""
from __future__ import annotations

import json
import re
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

_SERVICE_DETAIL_PATTERN = re.compile(r"^/services/(?P<service_id>[^/]+)$")

_PATCHABLE_FIELDS = {"labels", "duration_min", "buffer_min", "price_min", "price_max", "ai_notes", "active", "sort_order"}
_CREATE_REQUIRED_FIELDS = {"labels", "duration_min"}
_CREATE_OPTIONAL_FIELDS = {"buffer_min", "price_min", "price_max", "ai_notes", "sort_order"}


def _serialize_service(
    service_id: Any,
    labels: dict[str, Any] | None,
    duration_min: int,
    buffer_min: int,
    price_min: Any,
    price_max: Any,
    ai_notes: str | None,
    active: bool,
    sort_order: int | None,
    default_language: str | None,
) -> dict[str, Any]:
    labels = labels or {}
    label = labels.get(default_language) or next(iter(labels.values()), {})
    return {
        "service_id": str(service_id),
        "name": label.get("name"),
        "labels": labels,
        "duration_min": duration_min,
        "buffer_min": buffer_min,
        "price_min": float(price_min) if price_min is not None else None,
        "price_max": float(price_max) if price_max is not None else None,
        "ai_notes": ai_notes,
        "active": active,
        "sort_order": sort_order,
    }


def list_services(conn: psycopg.Connection, tenant_id: str, include_inactive: bool = False) -> list[dict[str, Any]]:
    tenant_row = conn.execute("SELECT default_language FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    default_language = tenant_row[0] if tenant_row else None

    query = (
        "SELECT id, labels, duration_min, buffer_min, price_min, price_max, ai_notes, active, sort_order "
        "FROM services WHERE tenant_id = %s"
    )
    params: list[Any] = [tenant_id]
    if not include_inactive:
        query += " AND active = true"
    query += " ORDER BY sort_order NULLS LAST, id"

    rows = conn.execute(query, params).fetchall()
    return [_serialize_service(*row, default_language) for row in rows]


def fetch_service(conn: psycopg.Connection, tenant_id: str, service_id: str) -> dict[str, Any] | None:
    tenant_row = conn.execute("SELECT default_language FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    default_language = tenant_row[0] if tenant_row else None

    row = conn.execute(
        "SELECT id, labels, duration_min, buffer_min, price_min, price_max, ai_notes, active, sort_order "
        "FROM services WHERE tenant_id = %s AND id = %s",
        (tenant_id, service_id),
    ).fetchone()
    if row is None:
        return None
    return _serialize_service(*row, default_language)


def handle_list_services_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    include_inactive = (event.get("queryStringParameters") or {}).get("include_inactive") == "true"

    with tenant_scope(conn, tenant_id):
        services = list_services(conn, tenant_id, include_inactive=include_inactive)
    return {"statusCode": 200, "body": json.dumps({"services": services})}


def handle_create_service_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    missing = _CREATE_REQUIRED_FIELDS - body.keys()
    if missing:
        return {"statusCode": 400, "body": json.dumps({"error": f"missing required fields: {sorted(missing)}"})}

    fields = {"labels": body["labels"], "duration_min": body["duration_min"]}
    for field in _CREATE_OPTIONAL_FIELDS:
        if field in body:
            fields[field] = body[field]

    with tenant_scope(conn, tenant_id):
        service_row = conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, price_min, price_max, "
            "ai_notes, sort_order) VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
            (
                tenant_id,
                Jsonb(fields["labels"]),
                fields["duration_min"],
                fields.get("buffer_min", 0),
                fields.get("price_min"),
                fields.get("price_max"),
                fields.get("ai_notes"),
                fields.get("sort_order"),
            ),
        ).fetchone()
        service = fetch_service(conn, tenant_id, str(service_row[0]))

    return {"statusCode": 201, "body": json.dumps(service)}


def handle_update_service_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _SERVICE_DETAIL_PATTERN.match(path)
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

    service_id = match.group("service_id")
    assignments = ", ".join(f"{field} = %s" for field in updates)
    values = [Jsonb(value) if field == "labels" else value for field, value in updates.items()]

    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            f"UPDATE services SET {assignments} WHERE tenant_id = %s AND id = %s RETURNING id",
            (*values, tenant_id, service_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        service = fetch_service(conn, tenant_id, service_id)

    return {"statusCode": 200, "body": json.dumps(service)}


def handle_delete_service_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    """Delete a service outright. Existing bookings keep their own snapshot;
    this only removes it from the offerable list."""
    path = event.get("path") or event.get("rawPath") or ""
    match = _SERVICE_DETAIL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    service_id = match.group("service_id")
    with tenant_scope(conn, tenant_id):
        # bookings.service_id is a NOT NULL FK, so a service with any booking
        # history cannot be hard-deleted. Tell the client to deactivate instead
        # (set active=false) rather than raising an opaque FK error.
        has_bookings = conn.execute(
            "SELECT 1 FROM bookings WHERE tenant_id = %s AND service_id = %s LIMIT 1",
            (tenant_id, service_id),
        ).fetchone()
        if has_bookings is not None:
            return {
                "statusCode": 409,
                "body": json.dumps({"error": "service has bookings; deactivate it instead of deleting"}),
            }
        row = conn.execute(
            "DELETE FROM services WHERE tenant_id = %s AND id = %s RETURNING id",
            (tenant_id, service_id),
        ).fetchone()
        if row is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    return {"statusCode": 204, "body": ""}
