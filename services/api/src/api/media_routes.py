"""Presigned S3 upload URLs for outbound media attachments (SPEC.md
section 9.6: "Media stored in S3, referenced from messages"). The app
requests a URL here, PUTs the file bytes straight to S3, then sends a
manual message referencing the returned media_s3_key
(conversation_actions.py) - api never touches the bytes itself.
"""
from __future__ import annotations

import json
import re
import uuid
from collections.abc import Callable
from typing import Any

import psycopg
from shared.db import tenant_scope

from .auth import RequestError, authenticated_tenant_id
from .rate_limit import check_and_increment

_MEDIA_UPLOAD_URL_PATTERN = re.compile(r"^/conversations/(?P<conversation_id>[^/]+)/media-upload-url$")

# (key, content_type) -> a short-lived presigned PUT url
PresignPut = Callable[[str, str], str]


def handle_create_media_upload_url_request(
    conn: psycopg.Connection, presign_put: PresignPut, event: dict[str, Any]
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _MEDIA_UPLOAD_URL_PATTERN.match(path)
    if match is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    try:
        tenant_id = authenticated_tenant_id(conn, event)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    # SPEC.md section 15 Phase 4: each upload url is an S3 write a
    # provider could otherwise hammer for free.
    if not check_and_increment(conn, tenant_id, "media_upload", limit=20, window_seconds=60):
        return {"statusCode": 429, "body": json.dumps({"error": "too many uploads, slow down"})}

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {"statusCode": 400, "body": json.dumps({"error": "invalid JSON body"})}

    content_type = body.get("content_type")
    if not content_type:
        return {"statusCode": 400, "body": json.dumps({"error": "content_type is required"})}

    conversation_id = match.group("conversation_id")
    with tenant_scope(conn, tenant_id):
        conv_row = conn.execute(
            "SELECT id FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()
    if conv_row is None:
        return {"statusCode": 404, "body": json.dumps({"error": "not found"})}

    media_s3_key = f"tenants/{tenant_id}/outbound/{uuid.uuid4()}"
    upload_url = presign_put(media_s3_key, content_type)
    return {"statusCode": 200, "body": json.dumps({"media_s3_key": media_s3_key, "upload_url": upload_url})}
