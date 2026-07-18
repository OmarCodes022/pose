import uuid

from shared.db import tenant_scope
from shared.language import LanguageGate

from agent_runner.bedrock_client import ConverseResult
from agent_runner.outbound_gate import validate_outbound, write_language_gate_draft


class FakeConverseClient:
    def __init__(self, retry_text: str):
        self._retry_text = retry_text
        self.calls = 0

    def call_with_tools(self, system_blocks, messages, tool_executor):
        self.calls += 1
        return ConverseResult(text=self._retry_text)


GATE = LanguageGate(whitelist=["fr", "es"], default_language="fr")


def test_matching_reply_passes_through_without_a_retry():
    client = FakeConverseClient(retry_text="unused")
    result = validate_outbound(
        client, GATE, [], [], lambda n, a: None, "fr", "Bonjour, votre rendez-vous est confirme pour lundi"
    )
    assert result.text == "Bonjour, votre rendez-vous est confirme pour lundi"
    assert result.retried is False
    assert client.calls == 0


def test_mismatched_reply_retries_once_and_succeeds():
    client = FakeConverseClient(retry_text="Bonjour, votre rendez-vous est confirme pour lundi")
    result = validate_outbound(
        client, GATE, [], [], lambda n, a: None, "fr", "Hello, your appointment is confirmed for Monday"
    )
    assert result.text == "Bonjour, votre rendez-vous est confirme pour lundi"
    assert result.retried is True
    assert result.escalated is False
    assert client.calls == 1


def test_mismatched_reply_still_wrong_after_retry_is_escalated():
    client = FakeConverseClient(retry_text="Hello again, still in English")
    result = validate_outbound(
        client, GATE, [], [], lambda n, a: None, "fr", "Hello, your appointment is confirmed for Monday"
    )
    assert result.text is None
    assert result.retried is True
    assert result.escalated is True


def test_write_language_gate_draft(db_conn):
    tenant_id = uuid.uuid4()
    conversation_id = uuid.uuid4()
    customer_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
            (tenant_id,),
        )
        db_conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        db_conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
        draft_id = write_language_gate_draft(db_conn, str(tenant_id), str(conversation_id), "Hello still wrong")

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT purpose, status FROM drafts WHERE id = %s AND tenant_id = %s", (draft_id, tenant_id)
        ).fetchone()
    assert row == ("language_gate", "pending_approval")
