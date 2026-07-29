import uuid
from datetime import datetime, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.inbound_events import capture_inbound_reaction, clear_conversation_unread, record_missed_call


def _seed_tenant(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )


def _seed_conversation_with_message(conn, tenant_id, wa_message_id="wa-target"):
    customer_id = uuid.uuid4()
    conversation_id = uuid.uuid4()
    message_id = uuid.uuid4()
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, '+33600000009', 'Jamal')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (%s, %s, %s, %s, 'agent', 'text', 'Bonjour', now())",
            (message_id, tenant_id, conversation_id, wa_message_id),
        )
    return conversation_id, message_id


def _seed_conversation(conn, tenant_id, unread_count=0, unread_marked=False):
    customer_id = uuid.uuid4()
    conversation_id = uuid.uuid4()
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, '+33600000012', 'Yasmine')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, unread_count, unread_marked) "
            "VALUES (%s, %s, %s, 'fr', %s, %s)",
            (conversation_id, tenant_id, customer_id, unread_count, unread_marked),
        )
    return conversation_id


def _read_sync(tenant_id, conversation_id):
    return {"type": "read_sync", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id)}


def _reaction(tenant_id, wa_message_id, emoji):
    return {
        "tenant_id": str(tenant_id),
        "from_phone_number": "+33600000009",
        "kind": "reaction",
        "wa_message_id": wa_message_id,
        "content": emoji,
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }


def test_capture_inbound_reaction_records_a_customer_reaction(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _, message_id = _seed_conversation_with_message(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        result = capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-target", "❤️"))
        row = db_conn.execute(
            "SELECT actor, emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchone()

    assert result["status"] == "reaction_recorded"
    assert row == ("customer", "❤️")


def test_capture_inbound_reaction_replaces_on_re_react(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _, message_id = _seed_conversation_with_message(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-target", "\U0001f44d"))
        capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-target", "\U0001f64f"))
        rows = db_conn.execute(
            "SELECT emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchall()

    assert rows == [("\U0001f64f",)]


def test_capture_inbound_reaction_empty_emoji_removes(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _, message_id = _seed_conversation_with_message(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-target", "\U0001f44d"))
        result = capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-target", ""))
        rows = db_conn.execute(
            "SELECT emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, message_id),
        ).fetchall()

    assert result["status"] == "reaction_removed"
    assert rows == []


def test_capture_inbound_reaction_unknown_target_is_skipped(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_conversation_with_message(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        result = capture_inbound_reaction(db_conn, str(tenant_id), _reaction(tenant_id, "wa-does-not-exist", "❤️"))

    assert result["status"] == "reaction_target_unknown"


def test_record_missed_call_inserts_system_row_and_bumps_unread(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    envelope = {
        "tenant_id": str(tenant_id),
        "from_phone_number": "+33600000011",
        "kind": "system",
        "content": "missed_call",
        "wa_message_id": "wa-call-1",
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    with tenant_scope(db_conn, tenant_id):
        result = record_missed_call(db_conn, str(tenant_id), envelope)
        row = db_conn.execute(
            "SELECT kind, content, author FROM messages WHERE tenant_id = %s AND wa_message_id = 'wa-call-1'",
            (tenant_id,),
        ).fetchone()
        unread = db_conn.execute(
            "SELECT unread_count FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, result["conversation_id"]),
        ).fetchone()[0]

    assert result["status"] == "missed_call_recorded"
    assert row == ("system", "missed_call", "customer")
    assert unread == 1


def test_record_missed_call_is_idempotent_on_wa_message_id(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    envelope = {
        "tenant_id": str(tenant_id),
        "from_phone_number": "+33600000011",
        "kind": "system",
        "content": "missed_call",
        "wa_message_id": "wa-call-dup",
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    with tenant_scope(db_conn, tenant_id):
        first = record_missed_call(db_conn, str(tenant_id), envelope)
        second = record_missed_call(db_conn, str(tenant_id), envelope)
        count = db_conn.execute(
            "SELECT count(*) FROM messages WHERE tenant_id = %s AND wa_message_id = 'wa-call-dup'", (tenant_id,)
        ).fetchone()[0]

    assert first["inserted"] is True
    assert second["inserted"] is False
    assert count == 1


def test_clear_conversation_unread_zeroes_count_and_clears_marked(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = _seed_conversation(db_conn, tenant_id, unread_count=4, unread_marked=True)

    with tenant_scope(db_conn, tenant_id):
        result = clear_conversation_unread(db_conn, str(tenant_id), _read_sync(tenant_id, conversation_id))
        row = db_conn.execute(
            "SELECT unread_count, unread_marked FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()

    assert result["status"] == "unread_cleared"
    assert result["cleared"] is True
    assert row == (0, False)


def test_clear_conversation_unread_is_a_noop_when_already_read(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = _seed_conversation(db_conn, tenant_id, unread_count=0, unread_marked=False)

    with tenant_scope(db_conn, tenant_id):
        result = clear_conversation_unread(db_conn, str(tenant_id), _read_sync(tenant_id, conversation_id))

    # Nothing to clear: reports cleared=False so the caller skips a live-refresh.
    assert result["status"] == "unread_already_clear"
    assert result["cleared"] is False


def test_clear_conversation_unread_clears_a_manual_mark_even_with_zero_count(db_conn):
    # The owner manually marked the chat unread in posé (unread_marked=True) with
    # no unread messages; reading it on the phone must still clear the dot.
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = _seed_conversation(db_conn, tenant_id, unread_count=0, unread_marked=True)

    with tenant_scope(db_conn, tenant_id):
        result = clear_conversation_unread(db_conn, str(tenant_id), _read_sync(tenant_id, conversation_id))
        marked = db_conn.execute(
            "SELECT unread_marked FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()[0]

    assert result["cleared"] is True
    assert marked is False


def test_clear_conversation_unread_unknown_conversation_is_a_noop(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        result = clear_conversation_unread(db_conn, str(tenant_id), _read_sync(tenant_id, uuid.uuid4()))

    assert result["cleared"] is False
