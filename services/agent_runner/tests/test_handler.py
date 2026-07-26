import json
import uuid
from datetime import datetime, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.bedrock_client import ConverseResult
from agent_runner.handler import HandlerDeps, _process_record, process_message, process_send_result


class FakeConverseClient:
    def __init__(self, text: str):
        self._text = text
        self.calls = 0

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls += 1
        return ConverseResult(text=self._text)


class AlwaysWrongLanguageClient:
    def __init__(self):
        self.calls = 0

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls += 1
        return ConverseResult(text="This reply is always in English")


def _seed(conn, tenant_id, conversation_id, customer_id, service_id, ai_status="auto", ai_globally_paused=False):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, ai_globally_paused) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr", "en"]), ai_globally_paused),
        )
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) "
            "VALUES (%s, %s, %s, 60, 0, true)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage", "desc": "d"}})),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status) "
            "VALUES (%s, %s, %s, 'fr', %s)",
            (conversation_id, tenant_id, customer_id, ai_status),
        )


# conversation_id is accepted for call-site symmetry but no longer sent on
# the wire: the worker only sends a phone number, and process_message resolves
# it back to the seeded customer's (only) conversation - so the resolved id
# equals the seeded conversation_id the assertions use.
def _message(tenant_id, conversation_id=None, wa_message_id="wa1", content="Bonjour, vous avez de la place demain ?", from_phone_number="+33600000001"):
    return {
        "tenant_id": str(tenant_id),
        "from_phone_number": from_phone_number,
        "wa_message_id": wa_message_id,
        "content": content,
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }


def test_process_message_sends_reply_and_persists_it(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    sent = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("Bonjour, comment puis-je vous aider ?"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda t, c, m, text: sent.append((t, c, m, text)),
        notif_sender=lambda *a: None,
    )
    result = process_message(_message(tenant_id, conversation_id), deps)

    assert result["status"] == "sent"
    assert len(sent) == 1
    sent_tenant, sent_conversation, sent_message_id, sent_text = sent[0]
    assert (sent_tenant, sent_conversation, sent_text) == (
        str(tenant_id),
        str(conversation_id),
        "Bonjour, comment puis-je vous aider ?",
    )

    with tenant_scope(db_conn, tenant_id):
        rows = db_conn.execute(
            "SELECT id, author, content FROM messages WHERE tenant_id = %s AND conversation_id = %s ORDER BY sent_at",
            (tenant_id, conversation_id),
        ).fetchall()
    assert rows[0][1] == "customer"
    assert rows[-1][1:] == ("agent", "Bonjour, comment puis-je vous aider ?")
    assert str(rows[-1][0]) == sent_message_id


def test_process_message_publishes_message_created_for_the_inbound_and_the_reply(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    notified = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("Bonjour, comment puis-je vous aider ?"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda tenant, event, payload: notified.append((tenant, event, payload)),
    )
    process_message(_message(tenant_id, conversation_id), deps)

    assert [event for _, event, _ in notified] == ["message_created", "message_created"]
    assert all(payload == {"conversation_id": str(conversation_id)} for _, _, payload in notified)


def test_process_message_does_not_publish_message_created_for_a_duplicate_delivery(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, ai_status="paused")

    notified = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda tenant, event, payload: notified.append((tenant, event, payload)),
    )
    duplicate_message = _message(tenant_id, conversation_id, wa_message_id="wa-dup")
    process_message(duplicate_message, deps)
    process_message(duplicate_message, deps)

    assert len(notified) == 1


def test_process_message_persists_kind_and_media_s3_key_for_an_inbound_media_message(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, ai_status="paused")

    media_message = _message(tenant_id, conversation_id, content="")
    media_message["kind"] = "image"
    media_message["media_s3_key"] = "tenants/t1/inbound/wa1"

    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda *a: None,
    )
    process_message(media_message, deps)

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT kind, media_s3_key FROM messages WHERE tenant_id = %s AND conversation_id = %s", (tenant_id, conversation_id)
        ).fetchone()
    assert row == ("image", "tenants/t1/inbound/wa1")


def test_process_message_skips_when_conversation_not_auto(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, ai_status="paused")

    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda *a: None,
    )
    result = process_message(_message(tenant_id, conversation_id), deps)
    assert result["status"] == "skipped_not_auto"


def test_process_message_skips_when_ai_globally_paused(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, ai_globally_paused=True)

    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda *a: None,
    )
    result = process_message(_message(tenant_id, conversation_id), deps)
    assert result["status"] == "skipped_globally_paused"


def test_process_message_skips_when_a_newer_message_already_arrived(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'wa-newer', 'customer', 'text', 't la?', now())",
            (tenant_id, conversation_id),
        )

    fake_client = FakeConverseClient("unused")
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=fake_client,
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda *a: None,
    )
    older = _message(tenant_id, conversation_id, wa_message_id="wa-older", content="salut")
    older["sent_at"] = datetime(2020, 1, 1, tzinfo=timezone.utc).isoformat()

    result = process_message(older, deps)
    assert result["status"] == "skipped_burst"
    assert fake_client.calls == 0


def test_process_message_escalates_on_persistent_language_mismatch(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    sent = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=AlwaysWrongLanguageClient(),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda t, c, m, text: sent.append(text),
        notif_sender=lambda *a: None,
    )
    result = process_message(_message(tenant_id, conversation_id), deps)

    assert result["status"] == "escalated_language_gate"
    assert sent == []

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT purpose FROM drafts WHERE tenant_id = %s AND conversation_id = %s", (tenant_id, conversation_id)
        ).fetchone()
    assert row == ("language_gate",)


def test_process_message_routes_to_confirmation_trigger_instead_of_a_normal_reply(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, state_history, created_by) VALUES (gen_random_uuid(), %s, %s, %s, %s, now() + interval '20 minutes', "
            "now() + interval '80 minutes', 'awaiting_customer_confirmation', '[]', 'agent')",
            (tenant_id, customer_id, service_id, conversation_id),
        )

    notified = []
    main_client = FakeConverseClient("Parfait, merci de votre confirmation !")
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=main_client,
        classification_client=FakeConverseClient("CONFIRMATION"),
        outbound_sender=lambda *a: (_ for _ in ()).throw(AssertionError("must not send autonomously")),
        notif_sender=lambda tenant, event, payload: notified.append((tenant, event, payload)),
    )
    result = process_message(_message(tenant_id, conversation_id, content="oui je confirme pour tout a l heure"), deps)

    assert result["status"] == "confirmation_pending_approval"
    assert main_client.calls == 1  # the draft, not a full reply
    assert [event for _, event, _ in notified] == ["message_created", "confirmation_approval_ready"]

    with tenant_scope(db_conn, tenant_id):
        ai_status = db_conn.execute(
            "SELECT ai_status FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()[0]
    assert ai_status == "paused"


def test_process_send_result_records_wa_message_id(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    message_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (%s, %s, %s, 'agent', 'text', 'Bonjour', now())",
            (message_id, tenant_id, conversation_id),
        )

    result = process_send_result(
        db_conn,
        {"tenant_id": str(tenant_id), "message_id": str(message_id), "wa_message_id": "wa-sent-1"},
    )
    assert result == {"status": "wa_message_id_recorded", "message_id": str(message_id)}

    with tenant_scope(db_conn, tenant_id):
        wa_message_id = db_conn.execute(
            "SELECT wa_message_id FROM messages WHERE tenant_id = %s AND id = %s", (tenant_id, message_id)
        ).fetchone()[0]
    assert wa_message_id == "wa-sent-1"


def test_process_message_routes_a_reaction_to_capture_without_calling_the_ai(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)
    target_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (%s, %s, %s, 'wa-reacted', 'agent', 'text', 'Bonjour', now())",
            (target_id, tenant_id, conversation_id),
        )

    fake_client = FakeConverseClient("unused")
    notified = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=fake_client,
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: (_ for _ in ()).throw(AssertionError("reaction must not send")),
        notif_sender=lambda t, e, p: notified.append((t, e, p)),
    )
    reaction = {
        "tenant_id": str(tenant_id),
        "from_phone_number": "+33600000001",
        "kind": "reaction",
        "wa_message_id": "wa-reacted",
        "content": "❤️",
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    result = process_message(reaction, deps)

    assert result["status"] == "reaction_recorded"
    assert fake_client.calls == 0
    assert [e for _, e, _ in notified] == ["message_updated"]
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT actor, emoji FROM message_reactions WHERE tenant_id = %s AND message_id = %s",
            (tenant_id, target_id),
        ).fetchone()
    assert row == ("customer", "❤️")


def test_process_message_routes_a_missed_call_to_a_system_row(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    notified = []
    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda t, e, p: notified.append((t, e, p)),
    )
    missed = {
        "tenant_id": str(tenant_id),
        "from_phone_number": "+33600000001",
        "kind": "system",
        "content": "missed_call",
        "wa_message_id": "wa-missed",
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
    result = process_message(missed, deps)

    assert result["status"] == "missed_call_recorded"
    assert [e for _, e, _ in notified] == ["message_created"]
    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT kind, content FROM messages WHERE tenant_id = %s AND wa_message_id = 'wa-missed'", (tenant_id,)
        ).fetchone()
    assert row == ("system", "missed_call")


def test_process_send_result_records_delivery_status_by_wa_message_id(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'wa-tick', 'agent', 'text', 'Bonjour', now())",
            (tenant_id, conversation_id),
        )

    result = process_send_result(
        db_conn, {"tenant_id": str(tenant_id), "wa_message_id": "wa-tick", "status": "delivered"}
    )
    assert result["status"] == "delivery_status_recorded"

    with tenant_scope(db_conn, tenant_id):
        status = db_conn.execute(
            "SELECT status FROM messages WHERE tenant_id = %s AND wa_message_id = 'wa-tick'", (tenant_id,)
        ).fetchone()[0]
    assert status == "delivered"


def test_process_send_result_status_envelope_does_not_touch_wa_message_id(db_conn):
    # A status update has no message_id; the id-assignment branch must not run.
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'wa-keep', 'agent', 'text', 'x', now())",
            (tenant_id, conversation_id),
        )

    process_send_result(db_conn, {"tenant_id": str(tenant_id), "wa_message_id": "wa-keep", "status": "read"})

    with tenant_scope(db_conn, tenant_id):
        wa = db_conn.execute(
            "SELECT wa_message_id, status FROM messages WHERE tenant_id = %s AND wa_message_id = 'wa-keep'", (tenant_id,)
        ).fetchone()
    assert wa == ("wa-keep", "read")


def test_process_record_routes_send_result_records_by_event_source_arn(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    message_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (%s, %s, %s, 'agent', 'text', 'Bonjour', now())",
            (message_id, tenant_id, conversation_id),
        )

    deps = HandlerDeps(
        conn=db_conn,
        converse_client=FakeConverseClient("unused"),
        classification_client=FakeConverseClient("unused"),
        outbound_sender=lambda *a: None,
        notif_sender=lambda *a: None,
    )
    record = {
        "eventSourceARN": "arn:aws:sqs:eu-west-3:111111111111:rdv-send-result-test",
        "body": json.dumps({"tenant_id": str(tenant_id), "message_id": str(message_id), "wa_message_id": "wa-sent-2"}),
    }
    result = _process_record(record, deps)
    assert result == {"status": "wa_message_id_recorded", "message_id": str(message_id)}
