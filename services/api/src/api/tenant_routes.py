"""Tenant-level settings (SPEC.md section 10.5): languages whitelist +
default, confirmation window, approval timeout + behavior, overbook
ratio, quiet hours, the guided AI personality fields, and the section
10.1 global AI kill switch. Always "my own tenant" - resolved from the
authenticated Cognito user, never a path parameter, so there is
nothing here for RLS/ownership checks to get wrong.
"""
from __future__ import annotations

import json
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id

_PATCHABLE_FIELDS = {
    "business_name",
    "owner_name",
    "role",
    "app_locale",
    "languages",
    "default_language",
    "timezone",
    "confirmation_window_min",
    "approval_timeout_min",
    "approval_timeout_behavior",
    "overbook_ratio",
    "quiet_hours",
    "ai_personality",
    "ai_globally_paused",
    # Structured studio address (ADDRESS_CHANGE.md): the single source of a
    # booking address. The legacy business_address / access_info columns are
    # no longer patchable - the app writes only these four.
    "addr_street",
    "addr_city",
    "addr_zip",
    "addr_access_txt",
    "address_visibility",
    "tone",
    "msg_len",
}
_JSONB_FIELDS = {"languages", "quiet_hours", "ai_personality"}
_APPROVAL_TIMEOUT_BEHAVIORS = {"hold", "auto_approve"}
_ADDRESS_VISIBILITIES = {"private", "public"}
# The posé behavior screen's segmented pickers - exact value sets from the
# prototype (state.tone / state.msgLen and their toneOpts / lengthOpts).
_TONES = {"warm", "neutral", "direct"}
_MSG_LENS = {"short", "medium", "detailed"}


def fetch_tenant_settings(conn: psycopg.Connection, tenant_id: str) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT business_name, owner_name, role, app_locale, languages, default_language, timezone, "
        "confirmation_window_min, approval_timeout_min, approval_timeout_behavior, overbook_ratio, "
        "quiet_hours, ai_personality, ai_globally_paused, "
        "addr_street, addr_city, addr_zip, addr_access_txt, address_visibility, "
        "tone, msg_len FROM tenants WHERE id = %s",
        (tenant_id,),
    ).fetchone()
    if row is None:
        return None
    (
        business_name,
        owner_name,
        role,
        app_locale,
        languages,
        default_language,
        timezone_name,
        confirmation_window_min,
        approval_timeout_min,
        approval_timeout_behavior,
        overbook_ratio,
        quiet_hours,
        ai_personality,
        ai_globally_paused,
        addr_street,
        addr_city,
        addr_zip,
        addr_access_txt,
        address_visibility,
        tone,
        msg_len,
    ) = row
    return {
        "business_name": business_name,
        "owner_name": owner_name,
        "role": role,
        "app_locale": app_locale,
        "languages": list(languages or []),
        "default_language": default_language,
        "timezone": timezone_name,
        "confirmation_window_min": confirmation_window_min,
        "approval_timeout_min": approval_timeout_min,
        "approval_timeout_behavior": approval_timeout_behavior,
        "overbook_ratio": overbook_ratio,
        "quiet_hours": quiet_hours,
        "ai_personality": ai_personality,
        "ai_globally_paused": ai_globally_paused,
        "addr_street": addr_street,
        "addr_city": addr_city,
        "addr_zip": addr_zip,
        "addr_access_txt": addr_access_txt,
        "address_visibility": address_visibility,
        "tone": tone,
        "msg_len": msg_len,
    }


def handle_get_tenant_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    with tenant_scope(conn, tenant_id):
        settings = fetch_tenant_settings(conn, tenant_id)
    return {"statusCode": 200, "body": json.dumps(settings)}


def handle_update_tenant_request(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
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
    if "approval_timeout_behavior" in updates and updates["approval_timeout_behavior"] not in _APPROVAL_TIMEOUT_BEHAVIORS:
        return {"statusCode": 400, "body": json.dumps({"error": "approval_timeout_behavior must be 'hold' or 'auto_approve'"})}
    if "address_visibility" in updates and updates["address_visibility"] not in _ADDRESS_VISIBILITIES:
        return {"statusCode": 400, "body": json.dumps({"error": "address_visibility must be 'private' or 'public'"})}
    if "tone" in updates and updates["tone"] not in _TONES:
        return {"statusCode": 400, "body": json.dumps({"error": "tone must be 'warm', 'neutral' or 'direct'"})}
    if "msg_len" in updates and updates["msg_len"] not in _MSG_LENS:
        return {"statusCode": 400, "body": json.dumps({"error": "msg_len must be 'short', 'medium' or 'detailed'"})}

    assignments = ", ".join(f"{field} = %s" for field in updates)
    values = [Jsonb(value) if field in _JSONB_FIELDS else value for field, value in updates.items()]

    with tenant_scope(conn, tenant_id):
        conn.execute(f"UPDATE tenants SET {assignments} WHERE id = %s", (*values, tenant_id))
        settings = fetch_tenant_settings(conn, tenant_id)

    return {"statusCode": 200, "body": json.dumps(settings)}
