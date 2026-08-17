"""Tests for conversation-history replay (history.py): the fix for the
re-greeting loop, where every agent call previously saw only the newest
customer batch and no prior turns at all.
"""
import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.history import build_conversation_messages, load_conversation_history


def test_maps_authors_to_roles_and_keeps_order():
    rows = [
        ("customer", "text", "Hello"),
        ("agent", "text", "Bonjour !"),
        ("customer", "text", "Ca depend"),
    ]
    messages = build_conversation_messages(rows)
    assert [m["role"] for m in messages] == ["user", "assistant", "user"]
    assert messages[1]["content"] == [{"text": "Bonjour !"}]


def test_merges_consecutive_same_role_rows_into_one_turn():
    rows = [
        ("customer", "text", "salut"),
        ("customer", "text", "t la?"),
        ("agent", "text", "Oui !"),
        ("provider", "text", "je reprends la main"),
    ]
    messages = build_conversation_messages(rows)
    assert [m["role"] for m in messages] == ["user", "assistant"]
    assert messages[0]["content"] == [{"text": "salut\nt la?"}]
    # provider speaks for the business side, same as the agent
    assert messages[1]["content"] == [{"text": "Oui !\nje reprends la main"}]


def test_drops_leading_assistant_turns():
    rows = [("agent", "text", "Bonjour !"), ("customer", "text", "salut")]
    messages = build_conversation_messages(rows)
    assert [m["role"] for m in messages] == ["user"]


def test_empty_media_content_becomes_placeholder_and_empty_text_is_dropped():
    rows = [
        ("customer", "text", "regarde"),
        ("customer", "image", ""),
        ("agent", "text", ""),
        ("customer", "audio", None),
    ]
    messages = build_conversation_messages(rows)
    assert [m["role"] for m in messages] == ["user"]
    assert messages[0]["content"] == [{"text": "regarde\n[image message]\n[audio message]"}]


def test_empty_input_returns_no_messages():
    assert build_conversation_messages([]) == []


def _seed(conn, tenant_id, conversation_id, customer_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )


def _insert_message(conn, tenant_id, conversation_id, author, content, sent_at, kind="text", deleted_at=None):
    conn.execute(
        "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at, deleted_at) "
        "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s)",
        (tenant_id, conversation_id, author, kind, content, sent_at, deleted_at),
    )


def test_load_history_replays_the_transcript_excluding_deleted_and_system_rows(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed(db_conn, tenant_id, conversation_id, customer_id)
    t0 = datetime(2026, 7, 31, 18, 0, tzinfo=timezone.utc)
    with tenant_scope(db_conn, tenant_id):
        _insert_message(db_conn, tenant_id, conversation_id, "customer", "Hello", t0)
        _insert_message(db_conn, tenant_id, conversation_id, "agent", "Bonjour !", t0 + timedelta(minutes=1))
        _insert_message(
            db_conn, tenant_id, conversation_id, "customer", "missed_call",
            t0 + timedelta(minutes=2), kind="system",
        )
        _insert_message(
            db_conn, tenant_id, conversation_id, "agent", "oups",
            t0 + timedelta(minutes=3), deleted_at=t0 + timedelta(minutes=4),
        )
        _insert_message(db_conn, tenant_id, conversation_id, "customer", "Ca depend", t0 + timedelta(minutes=5))

        messages = load_conversation_history(db_conn, str(tenant_id), str(conversation_id))

    assert messages == [
        {"role": "user", "content": [{"text": "Hello"}]},
        {"role": "assistant", "content": [{"text": "Bonjour !"}]},
        {"role": "user", "content": [{"text": "Ca depend"}]},
    ]


def test_load_history_caps_to_the_most_recent_window(db_conn):
    tenant_id, conversation_id, customer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    _seed(db_conn, tenant_id, conversation_id, customer_id)
    t0 = datetime(2026, 7, 31, 18, 0, tzinfo=timezone.utc)
    with tenant_scope(db_conn, tenant_id):
        for index in range(6):
            author = "customer" if index % 2 == 0 else "agent"
            _insert_message(
                db_conn, tenant_id, conversation_id, author, f"m{index}", t0 + timedelta(minutes=index)
            )
        messages = load_conversation_history(db_conn, str(tenant_id), str(conversation_id), limit=3)

    # Window keeps the 3 newest (m3 assistant, m4 user, m5 assistant... here
    # m3 agent leads, so it is dropped to start on a user turn) - and the
    # oldest rows are gone entirely.
    texts = [m["content"][0]["text"] for m in messages]
    assert "m0" not in "".join(texts) and "m2" not in "".join(texts)
    assert messages[0]["role"] == "user"
