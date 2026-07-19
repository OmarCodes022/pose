import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.onboarding_routes import handle_create_tenant_request


def _seed_linked_tenant(conn, tenant_id, cognito_sub):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )


def _event(cognito_sub, body=None):
    event = {"path": "/tenants", "httpMethod": "POST", "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_create_tenant_creates_a_new_tenant_linked_to_the_caller(db_conn):
    cognito_sub = f"sub-{uuid.uuid4()}"
    body = json.dumps({"business_name": "Chez Jamal", "languages": ["fr", "en"], "default_language": "fr", "timezone": "Europe/Paris"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 201
    settings = json.loads(result["body"])
    assert settings["business_name"] == "Chez Jamal"
    assert settings["languages"] == ["fr", "en"]
    assert settings["default_language"] == "fr"
    assert settings["timezone"] == "Europe/Paris"

    row = db_conn.execute("SELECT cognito_sub FROM tenants WHERE business_name = 'Chez Jamal'").fetchone()
    assert row == (cognito_sub,)


def test_create_tenant_rejects_a_second_tenant_for_the_same_user(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = f"sub-{uuid.uuid4()}"
    _seed_linked_tenant(db_conn, tenant_id, cognito_sub)
    body = json.dumps({"business_name": "Second Salon", "languages": ["fr"], "default_language": "fr", "timezone": "Europe/Paris"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 409


def test_create_tenant_rejects_missing_required_fields(db_conn):
    cognito_sub = f"sub-{uuid.uuid4()}"
    body = json.dumps({"business_name": "Chez Jamal"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 400


def test_create_tenant_rejects_blank_business_name(db_conn):
    cognito_sub = f"sub-{uuid.uuid4()}"
    body = json.dumps({"business_name": "   ", "languages": ["fr"], "default_language": "fr", "timezone": "Europe/Paris"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 400


def test_create_tenant_rejects_empty_languages(db_conn):
    cognito_sub = f"sub-{uuid.uuid4()}"
    body = json.dumps({"business_name": "Chez Jamal", "languages": [], "default_language": "fr", "timezone": "Europe/Paris"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 400


def test_create_tenant_rejects_default_language_not_in_languages(db_conn):
    cognito_sub = f"sub-{uuid.uuid4()}"
    body = json.dumps({"business_name": "Chez Jamal", "languages": ["fr"], "default_language": "en", "timezone": "Europe/Paris"})

    result = handle_create_tenant_request(db_conn, _event(cognito_sub, body))

    assert result["statusCode"] == 400


def test_create_tenant_rejects_missing_authentication(db_conn):
    result = handle_create_tenant_request(db_conn, {"path": "/tenants", "httpMethod": "POST", "requestContext": {}})

    assert result["statusCode"] == 401
