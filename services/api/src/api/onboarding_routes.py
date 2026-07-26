"""Tenant provisioning (SPEC.md section 15 Phase 4): the first thing
a brand-new Cognito sign-up does after logging in with no tenant
linked yet. The tenants table itself has no RLS (it is the tenancy
anchor everything else scopes against), so the insert here needs no
tenant_scope wrapper - there is no tenant_id to scope by until this
row exists.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_cognito_sub, resolve_tenant_id
from .tenant_routes import fetch_tenant_settings

_REQUIRED_FIELDS = {"business_name", "languages", "default_language", "timezone"}

# Default guided conversation flow every new studio starts with. Columns:
# ("order", key, required); goal/instructions stay null, enabled defaults true.
_DEFAULT_FLOW_STEPS = (
    (1, "greeting", True),
    (2, "propose_services", True),
    (3, "schedule", True),
    (4, "collect_details", False),
    (5, "confirmation_notice", True),
)

# Default weekly availability. weekday 0=Mon .. 6=Sunday (WEEKDAY_LABELS
# order). Mon-Fri 09:00-18:00, Sat 10:00-16:00, Sun closed (no rule).
_DEFAULT_AVAILABILITY_RULES = (
    (0, "09:00", "18:00"),
    (1, "09:00", "18:00"),
    (2, "09:00", "18:00"),
    (3, "09:00", "18:00"),
    (4, "09:00", "18:00"),
    (5, "10:00", "16:00"),
)


def _seed_tenant_defaults(conn: psycopg.Connection, tenant_id: str) -> None:
    """Seed the default flow + weekly availability for a brand-new tenant.

    Scoped inserts: flow_steps and availability_rules both enforce RLS on
    current_setting('app.tenant_id'), so the seed runs inside tenant_scope.
    """
    with tenant_scope(conn, tenant_id), conn.cursor() as cur:
        cur.executemany(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, required, enabled) '
            "VALUES (gen_random_uuid(), %s, %s, %s, %s, true)",
            [(tenant_id, order, key, required) for order, key, required in _DEFAULT_FLOW_STEPS],
        )
        cur.executemany(
            "INSERT INTO availability_rules (id, tenant_id, weekday, start_time, end_time) "
            "VALUES (gen_random_uuid(), %s, %s, %s, %s)",
            [(tenant_id, weekday, start, end) for weekday, start, end in _DEFAULT_AVAILABILITY_RULES],
        )


def handle_create_tenant_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        cognito_sub = authenticated_cognito_sub(event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    if resolve_tenant_id(conn, cognito_sub) is not None:
        return {"statusCode": 409, "body": json.dumps({"error": "this account is already linked to a tenant"})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    missing = _REQUIRED_FIELDS - body.keys()
    if missing:
        return {"statusCode": 400, "body": json.dumps({"error": f"missing required fields: {sorted(missing)}"})}

    business_name = (body["business_name"] or "").strip()
    languages = body["languages"]
    if not business_name:
        return {"statusCode": 400, "body": json.dumps({"error": "business_name is required"})}
    if not isinstance(languages, list) or not languages:
        return {"statusCode": 400, "body": json.dumps({"error": "languages must be a non-empty list"})}
    if body["default_language"] not in languages:
        return {"statusCode": 400, "body": json.dumps({"error": "default_language must be one of languages"})}

    row = conn.execute(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
        "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s) RETURNING id",
        (business_name, Jsonb(languages), body["default_language"], body["timezone"], cognito_sub),
    ).fetchone()
    tenant_id = str(row[0])

    _seed_tenant_defaults(conn, tenant_id)

    settings = fetch_tenant_settings(conn, tenant_id)
    return {"statusCode": 201, "body": json.dumps(settings)}
