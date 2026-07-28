import json
import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.tenant_routes import fetch_tenant_settings, handle_get_tenant_request, handle_update_tenant_request


def _seed_tenant(conn, tenant_id):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _event(cognito_sub, path="/tenant", method="GET", body=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_fetch_tenant_settings_returns_defaults(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        settings = fetch_tenant_settings(db_conn, str(tenant_id))

    assert settings["business_name"] == "Chez Test"
    assert settings["languages"] == ["fr"]
    assert settings["confirmation_window_min"] == 45
    assert settings["approval_timeout_behavior"] == "hold"
    assert settings["overbook_ratio"] == 2
    assert settings["ai_globally_paused"] is False


def test_handle_get_tenant_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_get_tenant_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["business_name"] == "Chez Test"


def test_handle_get_tenant_request_rejects_unlinked_user(db_conn):
    result = handle_get_tenant_request(db_conn, _event("no-such-sub"))

    assert result["statusCode"] == 403


def test_handle_update_tenant_request_updates_languages_and_default(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn,
        _event(cognito_sub, method="PATCH", body=json.dumps({"languages": ["fr", "en", "es"], "default_language": "en"})),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["languages"] == ["fr", "en", "es"]
    assert body["default_language"] == "en"


def test_fetch_tenant_settings_exposes_role_and_city_as_null_by_default(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        settings = fetch_tenant_settings(db_conn, str(tenant_id))

    assert settings["role"] is None
    assert settings["addr_street"] is None
    assert settings["addr_city"] is None


def test_handle_update_tenant_request_updates_role_and_structured_address(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn,
        _event(
            cognito_sub,
            method="PATCH",
            body=json.dumps(
                {
                    "role": "Massage therapist",
                    "addr_street": "12 rue des Lilas",
                    "addr_city": "Paris",
                    "addr_zip": "75011",
                    "addr_access_txt": "Digicode 24B12",
                }
            ),
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["role"] == "Massage therapist"
    assert body["addr_street"] == "12 rue des Lilas"
    assert body["addr_city"] == "Paris"
    assert body["addr_zip"] == "75011"
    assert body["addr_access_txt"] == "Digicode 24B12"


def test_handle_update_tenant_request_updates_quiet_hours_and_ai_personality(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn,
        _event(
            cognito_sub,
            method="PATCH",
            body=json.dumps(
                {
                    "quiet_hours": {"start": "22:00", "end": "08:00"},
                    "ai_personality": {"tone": "friendly", "tutoiement": True, "length": "short", "emoji": True},
                }
            ),
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["quiet_hours"] == {"start": "22:00", "end": "08:00"}
    assert body["ai_personality"]["tone"] == "friendly"


def test_handle_update_tenant_request_updates_scalar_settings(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn,
        _event(
            cognito_sub,
            method="PATCH",
            body=json.dumps(
                {
                    "confirmation_window_min": 60,
                    "approval_timeout_min": 30,
                    "approval_timeout_behavior": "auto_approve",
                    "overbook_ratio": 3,
                }
            ),
        ),
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["confirmation_window_min"] == 60
    assert body["approval_timeout_min"] == 30
    assert body["approval_timeout_behavior"] == "auto_approve"
    assert body["overbook_ratio"] == 3


def test_handle_update_tenant_request_rejects_invalid_approval_timeout_behavior(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"approval_timeout_behavior": "banana"}))
    )

    assert result["statusCode"] == 400


def test_handle_update_tenant_request_rejects_empty_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(db_conn, _event(cognito_sub, method="PATCH", body="{}"))

    assert result["statusCode"] == 400


def test_handle_update_tenant_request_only_updates_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)

    handle_update_tenant_request(db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"business_name": "Renamed"})))

    with tenant_scope(db_conn, other_tenant_id):
        other_settings = fetch_tenant_settings(db_conn, str(other_tenant_id))
    assert other_settings["business_name"] == "Chez Test"


def test_fetch_tenant_settings_defaults_address_visibility_to_private(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        settings = fetch_tenant_settings(db_conn, str(tenant_id))

    assert settings["address_visibility"] == "private"


def test_handle_get_tenant_request_exposes_address_visibility(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_get_tenant_request(db_conn, _event(cognito_sub))

    body = json.loads(result["body"])
    assert body["address_visibility"] == "private"


def test_handle_update_tenant_request_sets_address_visibility_public(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"address_visibility": "public"}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["address_visibility"] == "public"


def test_handle_update_tenant_request_rejects_invalid_address_visibility(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"address_visibility": "sometimes"}))
    )

    assert result["statusCode"] == 400


def test_handle_update_tenant_request_toggles_ai_globally_paused(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"ai_globally_paused": True}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["ai_globally_paused"] is True


def test_fetch_tenant_settings_defaults_tone_and_msg_len(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        settings = fetch_tenant_settings(db_conn, str(tenant_id))

    # the posé prototype's initial state: tone 'warm', msgLen 'short'
    assert settings["tone"] == "warm"
    assert settings["msg_len"] == "short"


def test_handle_update_tenant_request_updates_tone_and_msg_len(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(
        db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"tone": "direct", "msg_len": "detailed"}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["tone"] == "direct"
    assert body["msg_len"] == "detailed"


def test_handle_update_tenant_request_accepts_each_tone_and_msg_len_value(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    for tone in ("warm", "neutral", "direct"):
        result = handle_update_tenant_request(db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"tone": tone})))
        assert result["statusCode"] == 200
    for msg_len in ("short", "medium", "detailed"):
        result = handle_update_tenant_request(
            db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"msg_len": msg_len}))
        )
        assert result["statusCode"] == 200


def test_handle_update_tenant_request_rejects_invalid_tone(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"tone": "shouty"})))

    assert result["statusCode"] == 400


def test_handle_update_tenant_request_rejects_invalid_msg_len(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_tenant_request(db_conn, _event(cognito_sub, method="PATCH", body=json.dumps({"msg_len": "novel"})))

    assert result["statusCode"] == 400
