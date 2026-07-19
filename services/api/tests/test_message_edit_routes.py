import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.message_edit_routes import handle_delete_message_request, handle_edit_message_request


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


def _seed_message(conn, tenant_id, conversation_id, author="provider", content="a bientot", wa_message_id="wa1", deleted_at=False):
    message_id = uuid.uuid4()
    deleted_at_expr = "now()" if deleted_at else "NULL"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at, deleted_at) "
            f"VALUES (%s, %s, %s, %s, 'text', %s, %s, now(), {deleted_at_expr})",
            (message_id, tenant_id, conversation_id, author, content, wa_message_id),
        )
    return message_id


def _event(cognito_sub, path, body=None):
    event = {"path": path, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_edit_message_updates_content_and_enqueues(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, content="original")

    sent = []
    result = handle_edit_message_request(
        db_conn,
        sent.append,
        _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "corrected"}'),
    )

    assert result["statusCode"] == 200
    assert len(sent) == 1
    assert sent[0] == {
        "action": "edit",
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
        "message_id": str(message_id),
        "wa_message_id": "wa1",
        "text": "corrected",
    }

    with tenant_scope(db_conn, tenant_id):
        content = db_conn.execute("SELECT content FROM messages WHERE id = %s", (message_id,)).fetchone()[0]
    assert content == "corrected"


def test_edit_message_publishes_message_updated(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    notified = []
    handle_edit_message_request(
        db_conn,
        lambda envelope: None,
        lambda t, e, p: notified.append((t, e, p)),
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "corrected"}'),
    )

    assert notified == [(str(tenant_id), "message_updated", {"conversation_id": str(conversation_id), "message_id": str(message_id)})]


def test_edit_message_rejects_blank_text(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    result = handle_edit_message_request(
        db_conn, lambda envelope: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "  "}')
    )

    assert result["statusCode"] == 400


def test_edit_message_404_for_unknown_message(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)

    result = handle_edit_message_request(
        db_conn,
        lambda envelope: None,
        _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{uuid.uuid4()}", body='{"text": "hi"}'),
    )

    assert result["statusCode"] == 404


def test_edit_message_403_for_customer_message(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, author="customer")

    result = handle_edit_message_request(
        db_conn, lambda envelope: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "hi"}')
    )

    assert result["statusCode"] == 403


def test_edit_message_409_when_not_sent_yet(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, wa_message_id=None)

    result = handle_edit_message_request(
        db_conn, lambda envelope: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "hi"}')
    )

    assert result["statusCode"] == 409


def test_edit_message_409_when_already_deleted(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id, deleted_at=True)

    result = handle_edit_message_request(
        db_conn, lambda envelope: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}", body='{"text": "hi"}')
    )

    assert result["statusCode"] == 409


def test_delete_message_marks_deleted_at_and_enqueues(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    sent = []
    result = handle_delete_message_request(
        db_conn, sent.append, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}")
    )

    assert result["statusCode"] == 200
    assert sent == [
        {
            "action": "delete",
            "tenant_id": str(tenant_id),
            "conversation_id": str(conversation_id),
            "message_id": str(message_id),
            "wa_message_id": "wa1",
        }
    ]

    with tenant_scope(db_conn, tenant_id):
        deleted_at = db_conn.execute("SELECT deleted_at FROM messages WHERE id = %s", (message_id,)).fetchone()[0]
    assert deleted_at is not None


def test_delete_message_publishes_message_updated(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id)
    message_id = _seed_message(db_conn, tenant_id, conversation_id)

    notified = []
    handle_delete_message_request(
        db_conn,
        lambda envelope: None,
        lambda t, e, p: notified.append((t, e, p)),
        _event(cognito_sub, f"/conversations/{conversation_id}/messages/{message_id}"),
    )

    assert notified == [(str(tenant_id), "message_updated", {"conversation_id": str(conversation_id), "message_id": str(message_id)})]


def test_delete_message_404_for_another_tenant_message(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id)
    other_message_id = _seed_message(db_conn, other_tenant_id, other_conversation_id)

    result = handle_delete_message_request(
        db_conn, lambda envelope: None, _noop_notif, _event(cognito_sub, f"/conversations/{other_conversation_id}/messages/{other_message_id}")
    )

    assert result["statusCode"] == 404
