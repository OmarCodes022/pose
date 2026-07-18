import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.bedrock_client import ConverseResult
from agent_runner.confirmation import (
    classify_confirmation_intent,
    find_awaiting_confirmation_booking,
    generate_initial_approval_draft,
    handle_confirmation_trigger,
)


class FakeConverseClient:
    def __init__(self, text: str):
        self._text = text
        self.calls = 0

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls += 1
        return ConverseResult(text=self._text)


def _seed(conn, tenant_id, conversation_id, customer_id, booking_id, booking_state="awaiting_customer_confirmation"):
    service_id = uuid.uuid4()
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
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
            "VALUES (%s, %s, %s, 'fr', 'auto')",
            (conversation_id, tenant_id, customer_id),
        )
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, state_history, created_by) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'agent')",
            (
                booking_id,
                tenant_id,
                customer_id,
                service_id,
                conversation_id,
                datetime.now(timezone.utc) + timedelta(minutes=20),
                datetime.now(timezone.utc) + timedelta(minutes=80),
                booking_state,
                Jsonb([]),
            ),
        )


def test_find_awaiting_confirmation_booking_returns_matching_booking(db_conn):
    tenant_id, conversation_id, customer_id, booking_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id)

    with tenant_scope(db_conn, tenant_id):
        pending = find_awaiting_confirmation_booking(db_conn, str(tenant_id), str(customer_id))

    assert pending is not None
    assert pending.booking_id == str(booking_id)


def test_find_awaiting_confirmation_booking_returns_none_outside_the_window(db_conn):
    tenant_id, conversation_id, customer_id, booking_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, booking_state="tentative")

    with tenant_scope(db_conn, tenant_id):
        pending = find_awaiting_confirmation_booking(db_conn, str(tenant_id), str(customer_id))

    assert pending is None


def test_classify_confirmation_intent_true_for_confirmation():
    client = FakeConverseClient("CONFIRMATION")
    assert classify_confirmation_intent(client, "oui je viens toujours a 15h") is True


def test_classify_confirmation_intent_false_for_unrelated():
    client = FakeConverseClient("UNRELATED")
    assert classify_confirmation_intent(client, "vous faites aussi les massages du dos ?") is False


def test_generate_initial_approval_draft_returns_model_text():
    client = FakeConverseClient("Parfait, merci de votre confirmation !")
    draft = generate_initial_approval_draft(client, [{"text": "system"}], "fr")
    assert draft == "Parfait, merci de votre confirmation !"


def test_handle_confirmation_trigger_noop_when_no_pending_booking(db_conn):
    tenant_id, conversation_id, customer_id, booking_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, booking_state="tentative")

    classification_client = FakeConverseClient("CONFIRMATION")
    draft_client = FakeConverseClient("unused")
    with tenant_scope(db_conn, tenant_id):
        result = handle_confirmation_trigger(
            db_conn, classification_client, draft_client, str(tenant_id), str(conversation_id),
            str(customer_id), "oui je confirme", [{"text": "system"}], "fr",
        )

    assert result.triggered is False
    assert classification_client.calls == 0


def test_handle_confirmation_trigger_noop_when_message_is_unrelated(db_conn):
    tenant_id, conversation_id, customer_id, booking_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id)

    classification_client = FakeConverseClient("UNRELATED")
    draft_client = FakeConverseClient("unused")
    with tenant_scope(db_conn, tenant_id):
        result = handle_confirmation_trigger(
            db_conn, classification_client, draft_client, str(tenant_id), str(conversation_id),
            str(customer_id), "vous faites les massages du dos ?", [{"text": "system"}], "fr",
        )

        booking_state = db_conn.execute(
            "SELECT state FROM bookings WHERE tenant_id = %s AND id = %s", (tenant_id, booking_id)
        ).fetchone()[0]
        ai_status = db_conn.execute(
            "SELECT ai_status FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()[0]

    assert result.triggered is False
    assert booking_state == "awaiting_customer_confirmation"
    assert ai_status == "auto"
    assert draft_client.calls == 0


def test_handle_confirmation_trigger_pauses_ai_and_creates_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id)

    classification_client = FakeConverseClient("CONFIRMATION")
    draft_client = FakeConverseClient("Parfait, merci de votre confirmation !")
    with tenant_scope(db_conn, tenant_id):
        result = handle_confirmation_trigger(
            db_conn, classification_client, draft_client, str(tenant_id), str(conversation_id),
            str(customer_id), "oui je confirme", [{"text": "system"}], "fr",
        )

        booking_state = db_conn.execute(
            "SELECT state FROM bookings WHERE tenant_id = %s AND id = %s", (tenant_id, booking_id)
        ).fetchone()[0]
        ai_status = db_conn.execute(
            "SELECT ai_status FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()[0]
        draft_row = db_conn.execute(
            "SELECT purpose, status, booking_id FROM drafts WHERE tenant_id = %s AND id = %s",
            (tenant_id, result.draft_id),
        ).fetchone()

    assert result.triggered is True
    assert result.draft_text == "Parfait, merci de votre confirmation !"
    assert booking_state == "confirmation_pending_approval"
    assert ai_status == "paused"
    assert draft_row == ("confirm_approve", "pending_approval", booking_id)
