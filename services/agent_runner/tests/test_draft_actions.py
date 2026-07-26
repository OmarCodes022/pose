import uuid
from datetime import datetime, timedelta, timezone

import pytest
from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.bedrock_client import ConverseResult
from agent_runner.draft_actions import DraftActionError, process_draft_action


class FakeConverseClient:
    def __init__(self, text: str):
        self._text = text
        self.calls = 0

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls += 1
        return ConverseResult(text=self._text)


def _seed(conn, tenant_id, conversation_id, customer_id, booking_id, service_id):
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
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, state_history, created_by) VALUES (%s, %s, %s, %s, %s, %s, %s, 'confirmation_pending_approval', %s, 'agent')",
            (
                booking_id, tenant_id, customer_id, service_id, conversation_id,
                datetime.now(timezone.utc) + timedelta(hours=1), datetime.now(timezone.utc) + timedelta(hours=2),
                Jsonb([]),
            ),
        )


def _draft_purpose_and_path(conn, tenant_id, draft_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT purpose, path_chosen, status FROM drafts WHERE tenant_id = %s AND id = %s", (tenant_id, draft_id)
        ).fetchone()


def test_approve_action_creates_a_pending_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)

    client = FakeConverseClient("Parfait, confirme !")
    message = {
        "action": "approve",
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
        "booking_id": str(booking_id),
    }
    result = process_draft_action(db_conn, client, message)

    assert result["status"] == "draft_created"
    purpose, path_chosen, status = _draft_purpose_and_path(db_conn, tenant_id, result["draft_id"])
    assert (purpose, path_chosen, status) == ("confirm_approve", "approve", "pending_approval")


def test_reject_action_creates_a_pending_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)

    message = {
        "action": "reject",
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
        "booking_id": str(booking_id),
    }
    result = process_draft_action(db_conn, FakeConverseClient("Desolee !"), message)

    purpose, path_chosen, _ = _draft_purpose_and_path(db_conn, tenant_id, result["draft_id"])
    assert (purpose, path_chosen) == ("confirm_reject", "reject")


def test_propose_action_creates_a_pending_draft(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    new_starts_at = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()

    message = {
        "action": "propose",
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
        "booking_id": str(booking_id),
        "new_starts_at": new_starts_at,
    }
    result = process_draft_action(db_conn, FakeConverseClient("Demain a la meme heure ?"), message)

    purpose, path_chosen, _ = _draft_purpose_and_path(db_conn, tenant_id, result["draft_id"])
    assert (purpose, path_chosen) == ("propose_time", "propose")


def test_regenerate_action_appends_a_version(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    approve_result = process_draft_action(
        db_conn, FakeConverseClient("Premiere version"),
        {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id), "booking_id": str(booking_id)},
    )

    message = {
        "action": "regenerate",
        "tenant_id": str(tenant_id),
        "conversation_id": str(conversation_id),
        "draft_id": approve_result["draft_id"],
        "instruction": "plus court",
    }
    result = process_draft_action(db_conn, FakeConverseClient("Version courte"), message)

    assert result["status"] == "draft_regenerated"
    assert result["draft_id"] == approve_result["draft_id"]
    assert result["text"] == "Version courte"


def test_send_action_finalizes_and_transitions_booking(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    approve_result = process_draft_action(
        db_conn, FakeConverseClient("Parfait !"),
        {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id), "booking_id": str(booking_id)},
    )

    message = {
        "action": "send",
        "tenant_id": str(tenant_id),
        "draft_id": approve_result["draft_id"],
        "final_text": "Parfait !",
    }
    result = process_draft_action(db_conn, FakeConverseClient("unused"), message)

    assert result == {"status": "sent", "draft_id": approve_result["draft_id"]}
    with tenant_scope(db_conn, tenant_id):
        booking_state = db_conn.execute(
            "SELECT state FROM bookings WHERE tenant_id = %s AND id = %s", (tenant_id, booking_id)
        ).fetchone()[0]
    assert booking_state == "confirmed"


def test_send_action_does_not_load_conversation_context(db_conn):
    # "send" finalizes an already-generated draft - it must not need a
    # Bedrock call or a conversation lookup at all.
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    approve_result = process_draft_action(
        db_conn, FakeConverseClient("Parfait !"),
        {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id), "booking_id": str(booking_id)},
    )

    client = FakeConverseClient("must not be called")
    process_draft_action(
        db_conn, client, {"action": "send", "tenant_id": str(tenant_id), "draft_id": approve_result["draft_id"], "final_text": "Parfait !"}
    )
    assert client.calls == 0


def test_send_action_emits_address_followup_when_private(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE tenants SET address_visibility = 'private', business_address = %s, access_info = %s WHERE id = %s",
            ("12 rue de la Paix", "Code 1234", tenant_id),
        )
    approve_result = process_draft_action(
        db_conn, FakeConverseClient("Parfait !"),
        {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id), "booking_id": str(booking_id)},
    )

    sent = []
    result = process_draft_action(
        db_conn, FakeConverseClient("unused"),
        {"action": "send", "tenant_id": str(tenant_id), "draft_id": approve_result["draft_id"], "final_text": "Parfait !"},
        outbound_sender=lambda t, c, m, text: sent.append(text),
    )

    assert "address_message_id" in result
    assert sent == ["12 rue de la Paix\n\nCode 1234"]


def test_send_action_does_not_emit_address_when_public(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "UPDATE tenants SET address_visibility = 'public', business_address = %s WHERE id = %s",
            ("12 rue de la Paix", tenant_id),
        )
    approve_result = process_draft_action(
        db_conn, FakeConverseClient("Parfait !"),
        {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id), "booking_id": str(booking_id)},
    )

    sent = []
    result = process_draft_action(
        db_conn, FakeConverseClient("unused"),
        {"action": "send", "tenant_id": str(tenant_id), "draft_id": approve_result["draft_id"], "final_text": "Parfait !"},
        outbound_sender=lambda *a: sent.append(a),
    )

    assert result == {"status": "sent", "draft_id": approve_result["draft_id"]}
    assert sent == []


def test_unknown_action_raises(db_conn):
    tenant_id, conversation_id, customer_id, booking_id, service_id = (uuid.uuid4() for _ in range(5))
    _seed(db_conn, tenant_id, conversation_id, customer_id, booking_id, service_id)

    with pytest.raises(DraftActionError):
        process_draft_action(
            db_conn, FakeConverseClient("unused"),
            {"action": "cancel_everything", "tenant_id": str(tenant_id), "conversation_id": str(conversation_id)},
        )


def test_unknown_conversation_raises(db_conn):
    tenant_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )

    with pytest.raises(DraftActionError):
        process_draft_action(
            db_conn, FakeConverseClient("unused"),
            {"action": "approve", "tenant_id": str(tenant_id), "conversation_id": str(uuid.uuid4()), "booking_id": str(uuid.uuid4())},
        )
