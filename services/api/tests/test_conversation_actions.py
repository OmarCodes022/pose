import json
import uuid

import pytest
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.auth import RequestError
from api.conversation_actions import (
    handle_mark_read_request,
    handle_resume_request,
    handle_send_manual_message_request,
    handle_takeover_request,
    handle_update_conversation_request,
    parse_conversation_flags,
)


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


def _seed_conversation(conn, tenant_id, conversation_id, customer_name, ai_status="auto"):
    customer_id = uuid.uuid4()
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, %s)",
            (customer_id, tenant_id, phone_number, customer_name),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status) "
            "VALUES (%s, %s, %s, 'fr', %s)",
            (conversation_id, tenant_id, customer_id, ai_status),
        )


def _event(cognito_sub, path, body=None):
    event = {"path": path, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def _ai_status(conn, tenant_id, conversation_id):
    with tenant_scope(conn, tenant_id):
        row = conn.execute("SELECT ai_status FROM conversations WHERE id = %s", (conversation_id,)).fetchone()
    return row[0]


def test_takeover_sets_ai_status_manual(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_takeover_request(db_conn, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/takeover"))

    assert result["statusCode"] == 200
    assert _ai_status(db_conn, tenant_id, conversation_id) == "manual"


def test_takeover_publishes_ai_status_changed(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    notified = []
    handle_takeover_request(
        db_conn, lambda t, e, p: notified.append((t, e, p)), _event(cognito_sub, f"/conversations/{conversation_id}/takeover")
    )

    assert notified == [(str(tenant_id), "ai_status_changed", {"conversation_id": str(conversation_id), "ai_status": "manual"})]


def test_takeover_404_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_takeover_request(db_conn, _noop_notif, _event(cognito_sub, f"/conversations/{uuid.uuid4()}/takeover"))

    assert result["statusCode"] == 404


def test_takeover_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    result = handle_takeover_request(db_conn, _noop_notif, _event(cognito_sub, f"/conversations/{other_conversation_id}/takeover"))

    assert result["statusCode"] == 404


def test_resume_sets_ai_status_auto(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", ai_status="manual")

    result = handle_resume_request(db_conn, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/resume"))

    assert result["statusCode"] == 200
    assert _ai_status(db_conn, tenant_id, conversation_id) == "auto"


def _unread_count(conn, tenant_id, conversation_id):
    with tenant_scope(conn, tenant_id):
        row = conn.execute("SELECT unread_count FROM conversations WHERE id = %s", (conversation_id,)).fetchone()
    return row[0]


def _seed_inbound_message(conn, tenant_id, conversation_id, wa_message_id, sent_at_sql="now()"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at) "
            f"VALUES (%s, %s, %s, 'customer', 'text', 'coucou', %s, {sent_at_sql})",
            (uuid.uuid4(), tenant_id, conversation_id, wa_message_id),
        )


def test_mark_read_clears_unread_and_enqueues_a_read_receipt(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute("UPDATE conversations SET unread_count = 5 WHERE id = %s", (conversation_id,))
    # Two inbound with wa ids (newest first order matters) plus one without.
    _seed_inbound_message(db_conn, tenant_id, conversation_id, "wa-old", sent_at_sql="now() - interval '2 minutes'")
    _seed_inbound_message(db_conn, tenant_id, conversation_id, "wa-new", sent_at_sql="now()")
    _seed_inbound_message(db_conn, tenant_id, conversation_id, None)

    sent = []
    result = handle_mark_read_request(db_conn, sent.append, _event(cognito_sub, f"/conversations/{conversation_id}/read"))

    assert result["statusCode"] == 200
    assert result["body"] == '{"status": "read"}'
    assert _unread_count(db_conn, tenant_id, conversation_id) == 0
    assert len(sent) == 1
    assert sent[0]["action"] == "read"
    assert sent[0]["tenant_id"] == str(tenant_id)
    assert sent[0]["conversation_id"] == str(conversation_id)
    # Recent inbound (DESC by sent_at); the wa_message_id IS NULL row is excluded.
    assert sent[0]["wa_message_ids"] == ["wa-new", "wa-old"]


def test_mark_read_with_no_inbound_wa_ids_clears_unread_but_enqueues_nothing(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute("UPDATE conversations SET unread_count = 3 WHERE id = %s", (conversation_id,))

    sent = []
    result = handle_mark_read_request(db_conn, sent.append, _event(cognito_sub, f"/conversations/{conversation_id}/read"))

    assert result["statusCode"] == 200
    assert _unread_count(db_conn, tenant_id, conversation_id) == 0
    assert sent == []


def test_mark_read_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    sent = []
    result = handle_mark_read_request(db_conn, sent.append, _event(cognito_sub, f"/conversations/{other_conversation_id}/read"))

    assert result["statusCode"] == 404
    assert sent == []


def test_send_manual_message_inserts_provider_message_and_pauses_ai(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    sent = []

    def sender(envelope):
        sent.append(envelope)

    result = handle_send_manual_message_request(
        db_conn, sender, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"text": "a bientot"}')
    )

    assert result["statusCode"] == 202
    assert _ai_status(db_conn, tenant_id, conversation_id) == "manual"
    assert len(sent) == 1
    assert sent[0]["action"] == "send"
    assert sent[0]["tenant_id"] == str(tenant_id)
    assert sent[0]["conversation_id"] == str(conversation_id)
    assert sent[0]["text"] == "a bientot"

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT author, kind, content FROM messages WHERE conversation_id = %s", (conversation_id,)
        ).fetchone()
    assert row == ("provider", "text", "a bientot")


def test_send_manual_message_with_a_quoted_reply(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    quoted_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, wa_message_id, sent_at) "
            "VALUES (%s, %s, %s, 'customer', 'text', 'dispo demain ?', 'wa-quoted', now())",
            (quoted_id, tenant_id, conversation_id),
        )

    sent = []
    result = handle_send_manual_message_request(
        db_conn,
        sent.append,
        _noop_notif,
        _event(
            cognito_sub,
            f"/conversations/{conversation_id}/messages",
            body=f'{{"text": "oui 15h", "quoted_message_id": "{quoted_id}"}}',
        ),
    )

    assert result["statusCode"] == 202
    assert sent[0]["quoted_wa_message_id"] == "wa-quoted"
    assert sent[0]["quoted_from_me"] is False  # quoting the customer's message
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT quoted_wa_message_id FROM messages WHERE tenant_id = %s AND author = 'provider'",
            (tenant_id,),
        ).fetchone()
    assert row[0] == "wa-quoted"


def test_send_manual_message_quoting_an_unsent_message_is_a_409(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    quoted_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (%s, %s, %s, 'agent', 'text', 'pas encore parti', now())",
            (quoted_id, tenant_id, conversation_id),
        )

    result = handle_send_manual_message_request(
        db_conn,
        lambda *a: None,
        _noop_notif,
        _event(
            cognito_sub,
            f"/conversations/{conversation_id}/messages",
            body=f'{{"text": "oui", "quoted_message_id": "{quoted_id}"}}',
        ),
    )
    assert result["statusCode"] == 409


def test_send_manual_message_publishes_message_created(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    notified = []
    handle_send_manual_message_request(
        db_conn,
        lambda envelope: None,
        lambda t, e, p: notified.append((t, e, p)),
        _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"text": "a bientot"}'),
    )

    assert notified == [(str(tenant_id), "message_created", {"conversation_id": str(conversation_id)})]


def test_send_manual_message_sends_an_image_with_a_caption(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    sent = []
    result = handle_send_manual_message_request(
        db_conn,
        sent.append,
        _noop_notif,
        _event(
            cognito_sub,
            f"/conversations/{conversation_id}/messages",
            body='{"kind": "image", "media_s3_key": "tenants/t1/outbound/img1", "text": "voici la photo"}',
        ),
    )

    assert result["statusCode"] == 202
    assert sent[0]["kind"] == "image"
    assert sent[0]["media_s3_key"] == "tenants/t1/outbound/img1"
    assert sent[0]["text"] == "voici la photo"

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT author, kind, content, media_s3_key FROM messages WHERE conversation_id = %s", (conversation_id,)
        ).fetchone()
    assert row == ("provider", "image", "voici la photo", "tenants/t1/outbound/img1")


def test_send_manual_message_rejects_an_image_without_media_s3_key(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_send_manual_message_request(
        db_conn,
        lambda envelope: None,
        _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"kind": "image"}'),
    )

    assert result["statusCode"] == 400


def test_send_manual_message_rejects_an_unsupported_kind(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_send_manual_message_request(
        db_conn,
        lambda envelope: None,
        _noop_notif,
        _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"kind": "audio", "media_s3_key": "k1"}'),
    )

    assert result["statusCode"] == 400


def test_send_manual_message_rejects_blank_text(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_send_manual_message_request(
        db_conn, lambda *a: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"text": "   "}')
    )

    assert result["statusCode"] == 400


def test_send_manual_message_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    result = handle_send_manual_message_request(
        db_conn, lambda *a: None, _noop_notif, _event(cognito_sub, f"/conversations/{other_conversation_id}/messages", body='{"text": "hi"}')
    )

    assert result["statusCode"] == 404


def test_send_manual_message_429_once_the_rate_limit_is_exceeded(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    for _ in range(30):
        handle_send_manual_message_request(
            db_conn, lambda *a: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"text": "hi"}')
        )

    result = handle_send_manual_message_request(
        db_conn, lambda *a: None, _noop_notif, _event(cognito_sub, f"/conversations/{conversation_id}/messages", body='{"text": "hi"}')
    )

    assert result["statusCode"] == 429


def _flags(conn, tenant_id, conversation_id):
    with tenant_scope(conn, tenant_id):
        row = conn.execute(
            "SELECT pinned, muted, archived, unread_marked FROM conversations WHERE id = %s", (conversation_id,)
        ).fetchone()
    return row


def test_update_conversation_sets_the_patched_flags(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"pinned": true, "unread_marked": true}')
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body == {"pinned": True, "muted": False, "archived": False, "unread_marked": True}
    assert _flags(db_conn, tenant_id, conversation_id) == (True, False, False, True)


def test_update_conversation_partial_patch_leaves_the_other_flags(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"muted": true}')
    )

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"archived": true}')
    )

    assert result["statusCode"] == 200
    assert _flags(db_conn, tenant_id, conversation_id) == (False, True, True, False)


def test_update_conversation_can_clear_a_flag(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")
    handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"pinned": true}')
    )

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"pinned": false}')
    )

    assert result["statusCode"] == 200
    assert _flags(db_conn, tenant_id, conversation_id) == (False, False, False, False)


def test_update_conversation_writes_an_audit_row_with_before_and_after(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"archived": true}')
    )

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT actor, action, entity, entity_id, before, after FROM audit_log WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchone()
    actor, action, entity, entity_id, before, after = row
    assert actor == "provider"
    assert action == "conversation_flags_updated"
    assert entity == "conversation"
    assert str(entity_id) == str(conversation_id)
    # only the patched field is recorded, before/after style
    assert before == {"archived": False}
    assert after == {"archived": True}


def test_update_conversation_404_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{uuid.uuid4()}", body='{"pinned": true}')
    )

    assert result["statusCode"] == 404


def test_update_conversation_404_for_another_tenant_conversation(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    other_conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, other_tenant_id, other_conversation_id, "Not mine")

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{other_conversation_id}", body='{"pinned": true}')
    )

    assert result["statusCode"] == 404
    assert _flags(db_conn, other_tenant_id, other_conversation_id) == (False, False, False, False)


def test_update_conversation_rejects_empty_body(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_update_conversation_request(db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body="{}"))

    assert result["statusCode"] == 400


def test_update_conversation_rejects_a_non_boolean_flag(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body='{"pinned": "yes"}')
    )

    assert result["statusCode"] == 400
    assert _flags(db_conn, tenant_id, conversation_id) == (False, False, False, False)


def test_update_conversation_rejects_invalid_json(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal")

    result = handle_update_conversation_request(
        db_conn, _event(cognito_sub, f"/conversations/{conversation_id}", body="{not json")
    )

    assert result["statusCode"] == 400


# parse_conversation_flags is a pure function - these run without a database.


def test_parse_conversation_flags_accepts_any_subset():
    assert parse_conversation_flags({"pinned": True}) == {"pinned": True}
    assert parse_conversation_flags({"muted": False, "archived": True, "unread_marked": False}) == {
        "muted": False,
        "archived": True,
        "unread_marked": False,
    }


def test_parse_conversation_flags_ignores_unknown_fields():
    assert parse_conversation_flags({"pinned": True, "starred": True}) == {"pinned": True}


def test_parse_conversation_flags_rejects_a_non_boolean_value():
    with pytest.raises(RequestError) as exc_info:
        parse_conversation_flags({"muted": 1})
    assert exc_info.value.status_code == 400


def test_parse_conversation_flags_rejects_a_body_with_no_flags():
    with pytest.raises(RequestError) as exc_info:
        parse_conversation_flags({"starred": True})
    assert exc_info.value.status_code == 400
