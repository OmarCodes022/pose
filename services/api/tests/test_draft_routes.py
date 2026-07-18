import json
import uuid

import pytest
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.auth import RequestError, resolve_tenant_id
from api.draft_routes import (
    build_draft_action_message,
    handle_draft_action_request,
    parse_draft_action_request,
)


def _seed_tenant(conn, tenant_id, cognito_sub=None):
    # cognito_sub is UNIQUE and tenant_scope() commits (see conftest.py),
    # so reusing a literal across tests collides once the throwaway
    # database accumulates rows from earlier tests in the same run.
    cognito_sub = cognito_sub or f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _event(path, cognito_sub="sub-123", body=None):
    return {
        "path": path,
        "body": json.dumps(body) if body is not None else None,
        "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}},
    }


def test_resolve_tenant_id_finds_matching_tenant(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    with tenant_scope(db_conn, tenant_id):
        assert resolve_tenant_id(db_conn, cognito_sub) == str(tenant_id)


def test_resolve_tenant_id_returns_none_for_unknown_sub(db_conn):
    assert resolve_tenant_id(db_conn, "sub-does-not-exist") is None


def test_parse_draft_action_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = str(uuid.uuid4())
    draft_id = str(uuid.uuid4())

    action, request = parse_draft_action_request(
        db_conn, _event(f"/conversations/{conversation_id}/drafts/{draft_id}/approve", cognito_sub=cognito_sub)
    )

    assert action == "approve"
    assert request.tenant_id == str(tenant_id)
    assert request.conversation_id == conversation_id
    assert request.draft_id == draft_id


def test_parse_draft_action_request_rejects_unmatched_path(db_conn):
    with pytest.raises(RequestError) as exc_info:
        parse_draft_action_request(db_conn, _event("/services"))
    assert exc_info.value.status_code == 404


def test_parse_draft_action_request_rejects_missing_auth(db_conn):
    event = _event(f"/conversations/{uuid.uuid4()}/drafts/{uuid.uuid4()}/approve")
    event["requestContext"] = {}
    with pytest.raises(RequestError) as exc_info:
        parse_draft_action_request(db_conn, event)
    assert exc_info.value.status_code == 401


def test_parse_draft_action_request_rejects_unlinked_user(db_conn):
    with pytest.raises(RequestError) as exc_info:
        parse_draft_action_request(
            db_conn, _event(f"/conversations/{uuid.uuid4()}/drafts/{uuid.uuid4()}/approve", cognito_sub="nobody")
        )
    assert exc_info.value.status_code == 403


def test_parse_draft_action_request_rejects_invalid_json_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    event = _event(f"/conversations/{uuid.uuid4()}/drafts/{uuid.uuid4()}/approve", cognito_sub=cognito_sub)
    event["body"] = "{not json"
    with pytest.raises(RequestError) as exc_info:
        parse_draft_action_request(db_conn, event)
    assert exc_info.value.status_code == 400


def test_build_draft_action_message_approve_uses_previous_draft_id():
    from api.draft_routes import AuthenticatedRequest

    request = AuthenticatedRequest(
        tenant_id="t1", conversation_id="c1", draft_id="d1", body={"booking_id": "b1"}
    )
    message = build_draft_action_message("approve", request)
    assert message == {
        "action": "approve",
        "tenant_id": "t1",
        "conversation_id": "c1",
        "previous_draft_id": "d1",
        "booking_id": "b1",
    }


def test_build_draft_action_message_regenerate_uses_draft_id():
    from api.draft_routes import AuthenticatedRequest

    request = AuthenticatedRequest(
        tenant_id="t1", conversation_id="c1", draft_id="d1", body={"instruction": "plus court"}
    )
    message = build_draft_action_message("regenerate", request)
    assert message == {
        "action": "regenerate",
        "tenant_id": "t1",
        "conversation_id": "c1",
        "draft_id": "d1",
        "instruction": "plus court",
    }


def test_build_draft_action_message_missing_field_raises():
    from api.draft_routes import AuthenticatedRequest

    request = AuthenticatedRequest(tenant_id="t1", conversation_id="c1", draft_id="d1", body={})
    with pytest.raises(RequestError) as exc_info:
        build_draft_action_message("approve", request)
    assert exc_info.value.status_code == 400


def test_handle_draft_action_request_enqueues_and_returns_202(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = str(uuid.uuid4())
    draft_id = str(uuid.uuid4())

    sent = []
    result = handle_draft_action_request(
        db_conn,
        sent.append,
        _event(
            f"/conversations/{conversation_id}/drafts/{draft_id}/reject",
            cognito_sub=cognito_sub,
            body={"booking_id": "b1"},
        ),
    )

    assert result["statusCode"] == 202
    assert len(sent) == 1
    assert sent[0]["action"] == "reject"
    assert sent[0]["tenant_id"] == str(tenant_id)


def test_handle_draft_action_request_does_not_enqueue_on_error(db_conn):
    sent = []
    result = handle_draft_action_request(db_conn, sent.append, _event("/services"))
    assert result["statusCode"] == 404
    assert sent == []
