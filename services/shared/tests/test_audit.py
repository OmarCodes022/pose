import uuid

from psycopg.types.json import Jsonb
from shared.audit import write_audit_log
from shared.db import tenant_scope


def _seed_tenant(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )


def test_write_audit_log_records_actor_action_and_before_after(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    booking_id = uuid.uuid4()

    with tenant_scope(db_conn, tenant_id):
        write_audit_log(
            db_conn,
            str(tenant_id),
            "provider",
            "booking_confirmed",
            "booking",
            str(booking_id),
            before={"state": "awaiting_customer_confirmation"},
            after={"state": "confirmed"},
        )
        row = db_conn.execute(
            "SELECT actor, action, entity, entity_id, before, after FROM audit_log WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()

    assert row == (
        "provider",
        "booking_confirmed",
        "booking",
        booking_id,
        {"state": "awaiting_customer_confirmation"},
        {"state": "confirmed"},
    )


def test_write_audit_log_allows_no_entity_id_or_before_after(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    with tenant_scope(db_conn, tenant_id):
        write_audit_log(db_conn, str(tenant_id), "system", "session_disconnected", "wa_session")
        row = db_conn.execute(
            "SELECT actor, action, entity, entity_id, before, after FROM audit_log WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()

    assert row == ("system", "session_disconnected", "wa_session", None, None, None)


def test_write_audit_log_only_visible_within_its_own_tenant_scope(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)

    with tenant_scope(db_conn, tenant_id):
        write_audit_log(db_conn, str(tenant_id), "provider", "takeover", "conversation")

    with tenant_scope(db_conn, other_tenant_id):
        rows = db_conn.execute("SELECT 1 FROM audit_log").fetchall()

    assert rows == []
