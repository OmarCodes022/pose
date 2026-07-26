import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.inbound import resolve_conversation


def _seed_tenant(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr", "en"])),
        )


def test_resolve_conversation_creates_customer_and_conversation_on_first_contact(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        conversation_id = resolve_conversation(db_conn, str(tenant_id), "+33612345678")
        customer = db_conn.execute(
            "SELECT id, display_name FROM customers WHERE tenant_id = %s AND phone_number = %s",
            (tenant_id, "+33612345678"),
        ).fetchone()
        conv = db_conn.execute(
            "SELECT customer_id, active_language FROM conversations WHERE tenant_id = %s AND id = %s",
            (tenant_id, conversation_id),
        ).fetchone()

    assert customer is not None
    assert customer[1] == "+33612345678"  # display_name seeded with the number for an unknown contact
    assert str(conv[0]) == str(customer[0])
    assert conv[1] == "fr"  # started in the tenant's default language


def test_resolve_conversation_is_idempotent_and_reuses_the_conversation(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        first = resolve_conversation(db_conn, str(tenant_id), "+33612345678")
        second = resolve_conversation(db_conn, str(tenant_id), "+33612345678")
        customer_count = db_conn.execute(
            "SELECT count(*) FROM customers WHERE tenant_id = %s AND phone_number = %s",
            (tenant_id, "+33612345678"),
        ).fetchone()[0]
        conversation_count = db_conn.execute(
            "SELECT count(*) FROM conversations WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()[0]

    assert first == second
    assert customer_count == 1
    assert conversation_count == 1


def test_resolve_conversation_does_not_overwrite_an_existing_display_name(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        db_conn.execute(
            "INSERT INTO customers (tenant_id, phone_number, display_name) VALUES (%s, %s, 'Jamal')",
            (tenant_id, "+33612345678"),
        )
        resolve_conversation(db_conn, str(tenant_id), "+33612345678")
        name = db_conn.execute(
            "SELECT display_name FROM customers WHERE tenant_id = %s AND phone_number = %s",
            (tenant_id, "+33612345678"),
        ).fetchone()[0]

    assert name == "Jamal"  # a saved name is kept, not clobbered with the number
