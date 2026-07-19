"""Shared request auth (SPEC.md section 8.1.2's "never trust the
caller for scope" posture, applied to the api layer). Every route
resolves tenant_id from the authenticated Cognito user via
cognito_sub - never from the request body or path.
"""
from __future__ import annotations

from typing import Any

import psycopg


class RequestError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def resolve_tenant_id(conn: psycopg.Connection, cognito_sub: str) -> str | None:
    row = conn.execute("SELECT id FROM tenants WHERE cognito_sub = %s", (cognito_sub,)).fetchone()
    return str(row[0]) if row else None


def authenticated_cognito_sub(event: dict[str, Any]) -> str:
    """The raw Cognito identity, with no tenant lookup - used only by
    onboarding (section 15 Phase 4), where by definition no tenant is
    linked yet. Every other route wants authenticated_tenant_id below.
    """
    claims = event.get("requestContext", {}).get("authorizer", {}).get("claims", {})
    cognito_sub = claims.get("sub")
    if not cognito_sub:
        raise RequestError(401, "missing authenticated user")
    return cognito_sub


def authenticated_tenant_id(conn: psycopg.Connection, event: dict[str, Any]) -> str:
    cognito_sub = authenticated_cognito_sub(event)
    tenant_id = resolve_tenant_id(conn, cognito_sub)
    if tenant_id is None:
        raise RequestError(403, "authenticated user is not linked to a tenant")
    return tenant_id
