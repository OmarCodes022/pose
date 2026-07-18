"""Read-only services list (SPEC.md section 10.4's new-booking service
picker). The full Services CRUD (section 10.5 Settings) is a later
pass; this is just enough for the calendar to let a provider pick an
active service when creating a booking manually.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id


def list_services(conn: psycopg.Connection, tenant_id: str) -> list[dict[str, Any]]:
    tenant_row = conn.execute("SELECT default_language FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    default_language = tenant_row[0] if tenant_row else None

    rows = conn.execute(
        "SELECT id, labels, duration_min, buffer_min FROM services "
        "WHERE tenant_id = %s AND active = true ORDER BY sort_order NULLS LAST, id",
        (tenant_id,),
    ).fetchall()
    services = []
    for service_id, labels, duration_min, buffer_min in rows:
        label = (labels or {}).get(default_language) or next(iter((labels or {}).values()), {})
        services.append(
            {
                "service_id": str(service_id),
                "name": label.get("name"),
                "duration_min": duration_min,
                "buffer_min": buffer_min,
            }
        )
    return services


def handle_list_services_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        services = list_services(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps({"services": services})}
