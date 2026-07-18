import uuid
from datetime import datetime, timedelta, timezone

from shared.db import tenant_scope

from agent_runner.burst import collect_unprocessed_messages, is_latest_unprocessed_message, last_agent_reply_at


def _seed_conversation(conn, tenant_id, conversation_id, customer_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
            (tenant_id,),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )


def _insert_message(conn, tenant_id, conversation_id, author, content, sent_at):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, 'text', %s, %s)",
            (tenant_id, conversation_id, author, content, sent_at),
        )


def test_is_latest_when_no_newer_message_exists(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, customer_id)
    now = datetime.now(timezone.utc)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "salut", now)

    with tenant_scope(db_conn, tenant_id):
        assert is_latest_unprocessed_message(db_conn, str(tenant_id), str(conversation_id), now) is True


def test_is_not_latest_when_a_newer_message_already_arrived(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, customer_id)
    first = datetime.now(timezone.utc)
    second = first + timedelta(seconds=2)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "salut", first)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "t la?", second)

    with tenant_scope(db_conn, tenant_id):
        assert is_latest_unprocessed_message(db_conn, str(tenant_id), str(conversation_id), first) is False
        assert is_latest_unprocessed_message(db_conn, str(tenant_id), str(conversation_id), second) is True


def test_collect_unprocessed_messages_returns_batch_since_last_agent_reply(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, customer_id)
    t0 = datetime.now(timezone.utc)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "old message", t0)
    _insert_message(db_conn, tenant_id, conversation_id, "agent", "reponse", t0 + timedelta(seconds=1))
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "salut", t0 + timedelta(seconds=2))
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "t la?", t0 + timedelta(seconds=3))

    with tenant_scope(db_conn, tenant_id):
        since = last_agent_reply_at(db_conn, str(tenant_id), str(conversation_id))
        batch = collect_unprocessed_messages(db_conn, str(tenant_id), str(conversation_id), since)

    assert [m["content"] for m in batch] == ["salut", "t la?"]


def test_collect_unprocessed_messages_returns_everything_when_agent_never_replied(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, conversation_id, customer_id)
    t0 = datetime.now(timezone.utc)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "salut", t0)
    _insert_message(db_conn, tenant_id, conversation_id, "customer", "t la?", t0 + timedelta(seconds=1))

    with tenant_scope(db_conn, tenant_id):
        since = last_agent_reply_at(db_conn, str(tenant_id), str(conversation_id))
        batch = collect_unprocessed_messages(db_conn, str(tenant_id), str(conversation_id), since)

    assert since is None
    assert [m["content"] for m in batch] == ["salut", "t la?"]
