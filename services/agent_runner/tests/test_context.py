import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.context import load_conversation_context


def _seed(conn, tenant_id, conversation_id, customer_id, service_id, active_language="fr"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr", "es"])),
        )
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min, buffer_min, active) "
            "VALUES (%s, %s, %s, 60, 0, true)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage", "desc": "d"}})),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, '+33600000001', 'Jamal')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status) "
            "VALUES (%s, %s, %s, %s, 'auto')",
            (conversation_id, tenant_id, customer_id, active_language),
        )


def test_returns_none_for_unknown_conversation(db_conn):
    tenant_id = uuid.uuid4()
    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
    ctx = load_conversation_context(db_conn, str(tenant_id), str(uuid.uuid4()))
    assert ctx is None


def test_loads_context_without_inbound_text_keeps_stored_language(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, active_language="es")

    ctx = load_conversation_context(db_conn, str(tenant_id), str(conversation_id))

    assert ctx is not None
    assert ctx.active_language == "es"
    assert ctx.customer_id == str(customer_id)
    assert ctx.ai_status == "auto"
    assert "Jamal" in ctx.system_blocks[-2]["text"] or any("Jamal" in b.get("text", "") for b in ctx.system_blocks)


def test_loads_context_with_inbound_text_may_switch_active_language(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id, active_language="fr")

    ctx = load_conversation_context(
        db_conn, str(tenant_id), str(conversation_id), inbound_text="Muchas gracias por tu ayuda hoy"
    )

    assert ctx.active_language == "es"
    with tenant_scope(db_conn, tenant_id):
        stored = db_conn.execute(
            "SELECT active_language FROM conversations WHERE tenant_id = %s AND id = %s", (tenant_id, conversation_id)
        ).fetchone()[0]
    assert stored == "es"


def test_system_blocks_end_with_the_language_constraint(db_conn):
    tenant_id, conversation_id, customer_id, service_id = (uuid.uuid4() for _ in range(4))
    _seed(db_conn, tenant_id, conversation_id, customer_id, service_id)

    ctx = load_conversation_context(db_conn, str(tenant_id), str(conversation_id))

    assert "You reply ONLY in fr" in ctx.system_blocks[-1]["text"]
