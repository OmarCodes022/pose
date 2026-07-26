import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.message_action_routes import handle_forward_message_request, handle_react_message_request


def _noop_notif(tenant_id, event, payload):
    pass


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
            "VALUES (%s, %s, %s, 'fr', 'manual')",
            (conversation_id, tenant_id, customer_id),
        )


def _seed_message(conn, tenant_id, conversation_id, author="customer", wa_message_id="wa1"):
    message_id = uuid.uuid4()
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at) "
            "VALUES (%s, %s, %s, %s, 'text', 'coucou', %s, now())",
            (message_id, tenant_id, conversation_id, author, wa_message_id),
        )
    return message_id


def _event(cognito_sub, path, body=None):
    event = {"path": path, "httpMethod": "POST", "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_react_upserts_reaction_and_enqueues(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    sent = []
    result = handle_react_message_request(
        db_conn,
        sent.append,
        _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "❤️"}'),
    )

    assert result["statusCode"] == 202
    assert sent == [
        {
            "action": "react",
            "tenant_id": str(tenant_id),
            "conversation_id": str(conversation_id),
            "message_id": str(message_id),
            "wa_message_id": "wa1",
            "emoji": "❤️",
            "target_from_me": False,  # seeded message is the customer's
        }
    ]
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT actor, emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchone()
    assert row == ("agent", "❤️")


def test_react_to_our_own_message_sets_target_from_me(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, author="agent")

    sent = []
    handle_react_message_request(
        db_conn, sent.append, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "\U0001f44d"}'),
    )
    assert sent[0]["target_from_me"] is True


def test_react_replaces_an_existing_reaction(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "\U0001f44d"}'),
    )
    handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "\U0001f64f"}'),
    )

    with tenant_scope(db_conn, tenant_id):
        rows = db_conn.execute(
            "SELECT emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchall()
    assert rows == [("\U0001f64f",)]  # single row, replaced


def test_react_empty_emoji_removes_the_reaction(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "\U0001f44d"}'),
    )
    sent = []
    result = handle_react_message_request(
        db_conn, sent.append, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": ""}'),
    )

    assert result["statusCode"] == 202
    assert sent[0]["emoji"] == ""  # empty emoji still relayed so the worker removes it on WhatsApp
    with tenant_scope(db_conn, tenant_id):
        rows = db_conn.execute(
            "SELECT emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchall()
    assert rows == []


def test_react_missing_emoji_is_a_400(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    result = handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body="{}"),
    )
    assert result["statusCode"] == 400


def test_react_409_when_target_not_sent_yet(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, wa_message_id=None)

    result = handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/react", body='{"emoji": "\U0001f44d"}'),
    )
    assert result["statusCode"] == 409


def test_react_404_for_another_tenant_message(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id)
    other_message_id = _seed_message(db_conn, other_tenant_id, other_conversation_id)

    result = handle_react_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{other_conversation_id}/messages/{other_message_id}/react", body='{"emoji": "\U0001f44d"}'),
    )
    assert result["statusCode"] == 404


def test_forward_enqueues_forward_envelope(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, author="provider")

    sent = []
    result = handle_forward_message_request(
        db_conn, sent.append, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/forward", body='{"to_phone_number": "+33611223344"}'),
    )

    assert result["statusCode"] == 202
    assert sent == [
        {
            "action": "forward",
            "tenant_id": str(tenant_id),
            "conversation_id": str(conversation_id),
            "message_id": str(message_id),
            "wa_message_id": "wa1",
            "to_phone_number": "+33611223344",
            "kind": "text",
            "text": "coucou",  # source content resent by the worker
            "media_s3_key": None,
        }
    ]


def test_forward_carries_media_and_location_coordinates(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    loc_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at) "
            "VALUES (%s, %s, %s, 'provider', 'location', '48.8566,2.3522', 'wa-loc', now())",
            (loc_id, tenant_id, conversation_id),
        )

    sent = []
    handle_forward_message_request(
        db_conn, sent.append, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{loc_id}/forward", body='{"to_phone_number": "+33611223344"}'),
    )
    assert sent[0]["kind"] == "location"
    assert sent[0]["latitude"] == 48.8566
    assert sent[0]["longitude"] == 2.3522


def test_forward_rejects_a_bad_phone_number(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    result = handle_forward_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/forward", body='{"to_phone_number": "not-a-number"}'),
    )
    assert result["statusCode"] == 400


def test_forward_409_when_source_not_sent_yet(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, wa_message_id=None)

    result = handle_forward_message_request(
        db_conn, lambda *a: None, _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}/forward", body='{"to_phone_number": "+33611223344"}'),
    )
    assert result["statusCode"] == 409
