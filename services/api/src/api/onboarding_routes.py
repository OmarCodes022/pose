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

from .auth import RequestError, authenticated_cognito_sub, resolve_tenant_id
from .tenant_routes import fetch_tenant_settings

_REQUIRED_FIELDS = {"business_name", "languages", "default_language", "timezone"}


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

    settings = fetch_tenant_settings(conn, tenant_id)
    return {"statusCode": 201, "body": json.dumps(settings)}
