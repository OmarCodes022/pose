import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from notifier.push import NotifMessage, build_push_messages, deliver, fetch_push_tokens


def _seed_tenant_with_tokens(conn, tenant_id, tokens):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
        for token in tokens:
            conn.execute(
                "INSERT INTO push_tokens (id, tenant_id, expo_push_token, platform) VALUES (%s, %s, %s, 'ios')",
                (uuid.uuid4(), tenant_id, token),
            )


def test_fetch_push_tokens_returns_only_this_tenant_tokens(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant_with_tokens(db_conn, tenant_id, ["ExponentPushToken[aaa]", "ExponentPushToken[bbb]"])
    _seed_tenant_with_tokens(db_conn, other_tenant_id, ["ExponentPushToken[ccc]"])

    with tenant_scope(db_conn, tenant_id):
        tokens = fetch_push_tokens(db_conn, str(tenant_id))

    assert set(tokens) == {"ExponentPushToken[aaa]", "ExponentPushToken[bbb]"}


def test_fetch_push_tokens_empty_for_a_tenant_with_none_registered(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_tokens(db_conn, tenant_id, [])

    with tenant_scope(db_conn, tenant_id):
        tokens = fetch_push_tokens(db_conn, str(tenant_id))

    assert tokens == []


def test_build_push_messages_uses_known_event_copy():
    messages = build_push_messages(["ExponentPushToken[aaa]"], "booking_expired", {"booking_id": "b1"})
    assert messages == [
        {
            "to": "ExponentPushToken[aaa]",
            "title": "Booking expired",
            "body": "A customer did not confirm in time. The slot has been freed.",
            "data": {"booking_id": "b1"},
        }
    ]


def test_build_push_messages_falls_back_for_unknown_event():
    messages = build_push_messages(["ExponentPushToken[aaa]"], "some_future_event", {})
    assert messages[0]["title"] == "some_future_event"


def test_build_push_messages_one_entry_per_token():
    messages = build_push_messages(["a", "b", "c"], "booking_expired", {})
    assert [m["to"] for m in messages] == ["a", "b", "c"]


def test_deliver_sends_one_batch_call_with_all_tokens(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_tokens(db_conn, tenant_id, ["ExponentPushToken[aaa]", "ExponentPushToken[bbb]"])

    sent_batches = []
    with tenant_scope(db_conn, tenant_id):
        count = deliver(
            db_conn, sent_batches.append, NotifMessage(str(tenant_id), "booking_expired", {"booking_id": "b1"})
        )

    assert count == 2
    assert len(sent_batches) == 1
    assert len(sent_batches[0]) == 2


def test_deliver_is_a_noop_when_no_tokens_registered(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_tokens(db_conn, tenant_id, [])

    sent_batches = []
    with tenant_scope(db_conn, tenant_id):
        count = deliver(db_conn, sent_batches.append, NotifMessage(str(tenant_id), "booking_expired", {}))

    assert count == 0
    assert sent_batches == []


def test_deliver_skips_push_for_events_outside_the_fixed_section_13_list(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_tokens(db_conn, tenant_id, ["ExponentPushToken[aaa]"])

    sent_batches = []
    with tenant_scope(db_conn, tenant_id):
        count = deliver(db_conn, sent_batches.append, NotifMessage(str(tenant_id), "message_created", {"conversation_id": "c1"}))

    assert count == 0
    assert sent_batches == []
