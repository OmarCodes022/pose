import uuid
from datetime import datetime, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.bedrock_client import ConverseResult
from agent_runner.handler import HandlerDeps, process_message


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


def _message(tenant_id, conversation_id, wa_message_id="wa1", content="Bonjour, vous avez de la place demain ?"):
    return {
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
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
        outbound_sender=lambda t, c, text: sent.append((t, c, text)),
        notif_sender=lambda *a: None,
    )
    result = process_message(_message(tenant_id, conversation_id), deps)

    assert result["status"] == "sent"
    assert sent == [(str(tenant_id), str(conversation_id), "Bonjour, comment puis-je vous aider ?")]

    with tenant_scope(db_conn, tenant_id):
        rows = db_conn.execute(
            "SELECT author, content FROM messages WHERE tenant_id = %s AND conversation_id = %s ORDER BY sent_at",
            (tenant_id, conversation_id),
        ).fetchall()
    assert rows[0][0] == "customer"
    assert rows[-1] == ("agent", "Bonjour, comment puis-je vous aider ?")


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
        outbound_sender=lambda t, c, text: sent.append(text),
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
    assert notified and notified[0][1] == "confirmation_approval_ready"

    with tenant_scope(db_conn, tenant_id):
        ai_status = db_conn.execute(
            "SELECT ai_status FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()[0]
    assert ai_status == "paused"
