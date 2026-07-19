import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.media_routes import handle_create_media_upload_url_request


def _seed_tenant(conn, tenant_id):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _seed_conversation(conn, tenant_id, conversation_id):
    customer_id = uuid.uuid4()
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, 'Jamal')",
            (customer_id, tenant_id, phone_number),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status) "
            "VALUES (%s, %s, %s, 'fr', 'auto')",
            (conversation_id, tenant_id, customer_id),
        )


def _event(cognito_sub, path, body=None):
    event = {"path": path, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def _fake_presign_put(key, content_type):
    return f"https://example.test/{key}?content-type={content_type}"


def test_create_media_upload_url_returns_a_key_and_url(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)

    result = handle_create_media_upload_url_request(
        db_conn,
        _fake_presign_put,
        _event(cognito_sub, f"/conversations/{conversation_id}/media-upload-url", body='{"content_type": "image/jpeg"}'),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["media_s3_key"].startswith(f"tenants/{tenant_id}/outbound/")
    assert body["upload_url"] == f"https://example.test/{body['media_s3_key']}?content-type=image/jpeg"


def test_create_media_upload_url_rejects_missing_content_type(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)

    result = handle_create_media_upload_url_request(
        db_conn, _fake_presign_put, _event(cognito_sub, f"/conversations/{conversation_id}/media-upload-url", body="{}")
    )

    assert result["statusCode"] == 400


def test_create_media_upload_url_404_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_create_media_upload_url_request(
        db_conn,
        _fake_presign_put,
        _event(cognito_sub, f"/conversations/{uuid.uuid4()}/media-upload-url", body='{"content_type": "image/jpeg"}'),
    )

    assert result["statusCode"] == 404


def test_create_media_upload_url_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id)

    result = handle_create_media_upload_url_request(
        db_conn,
        _fake_presign_put,
        _event(cognito_sub, f"/conversations/{other_conversation_id}/media-upload-url", body='{"content_type": "image/jpeg"}'),
    )

    assert result["statusCode"] == 404


def test_create_media_upload_url_429_once_the_rate_limit_is_exceeded(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)

    for _ in range(20):
        handle_create_media_upload_url_request(
            db_conn, _fake_presign_put, _event(cognito_sub, f"/conversations/{conversation_id}/media-upload-url", body='{"content_type": "image/jpeg"}')
        )

    result = handle_create_media_upload_url_request(
        db_conn, _fake_presign_put, _event(cognito_sub, f"/conversations/{conversation_id}/media-upload-url", body='{"content_type": "image/jpeg"}')
    )

    assert result["statusCode"] == 429
