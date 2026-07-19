"""WebSocket connection lifecycle (SPEC.md section 10: "WebSocket for
live inbox/thread updates"). The REST API's Cognito authorizer
validates JWTs before Lambda ever runs (auth.py); a WebSocket API has
no equivalent built-in authorizer here, and React Native cannot set a
custom Authorization header on the connect handshake anyway, so the
access token travels as a query string parameter instead and is
verified with a real Cognito GetUser call - real signature/expiry
validation without reimplementing JWT verification ourselves.

$connect records the connection; $disconnect removes it. $default (any
inbound message from the client) is a no-op - the app never sends
anything over this socket, only receives.
"""
from __future__ import annotations

from typing import Any

import psycopg

from .auth import resolve_tenant_id


def cognito_sub_from_access_token(cognito_client: Any, access_token: str) -> str | None:
    try:
        response = cognito_client.get_user(AccessToken=access_token)
    except Exception:  # noqa: BLE001 - any failure here just means "not authenticated"
        return None
    for attribute in response.get("UserAttributes", []):
        if attribute["Name"] == "sub":
            return attribute["Value"]
    return None


def handle_ws_connect(conn: psycopg.Connection, cognito_client: Any, event: dict[str, Any]) -> dict[str, Any]:
    token = (event.get("queryStringParameters") or {}).get("token")
    if not token:
        return {"statusCode": 401, "body": "missing token"}

    cognito_sub = cognito_sub_from_access_token(cognito_client, token)
    if not cognito_sub:
        return {"statusCode": 401, "body": "invalid token"}

    tenant_id = resolve_tenant_id(conn, cognito_sub)
    if tenant_id is None:
        return {"statusCode": 403, "body": "authenticated user is not linked to a tenant"}

    connection_id = event["requestContext"]["connectionId"]
    conn.execute(
        "INSERT INTO ws_connections (connection_id, tenant_id) VALUES (%s, %s) ON CONFLICT (connection_id) DO NOTHING",
        (connection_id, tenant_id),
    )
    return {"statusCode": 200}


def handle_ws_disconnect(conn: psycopg.Connection, event: dict[str, Any]) -> dict[str, Any]:
    connection_id = event["requestContext"]["connectionId"]
    conn.execute("DELETE FROM ws_connections WHERE connection_id = %s", (connection_id,))
    return {"statusCode": 200}


def route_websocket_event(conn: psycopg.Connection, cognito_client: Any, event: dict[str, Any]) -> dict[str, Any]:
    route_key = event.get("requestContext", {}).get("routeKey")
    if route_key == "$connect":
        return handle_ws_connect(conn, cognito_client, event)
    if route_key == "$disconnect":
        return handle_ws_disconnect(conn, event)
    return {"statusCode": 200}
