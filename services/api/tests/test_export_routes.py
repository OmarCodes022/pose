import json
import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.export_routes import build_tenant_export, delete_all_tenant_data, handle_data_deletion_request, handle_export_request


def _seed_full_tenant(conn, tenant_id, business_name="Chez Test"):
    cognito_sub = f"sub-{uuid.uuid4()}"
    customer_id = uuid.uuid4()
    conversation_id = uuid.uuid4()
    service_id = uuid.uuid4()
    booking_id = uuid.uuid4()

    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, %s, %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, business_name, Jsonb(["fr"]), cognito_sub),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, 'Jamal')",
            (customer_id, tenant_id, f"+336{str(uuid.uuid4().int)[:8]}"),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, 'customer', 'text', 'salut', now())",
            (tenant_id, conversation_id),
        )
        conn.execute(
            "INSERT INTO services (id, tenant_id, labels, duration_min) VALUES (%s, %s, %s, 60)",
            (service_id, tenant_id, Jsonb({"fr": {"name": "Massage"}})),
        )
        conn.execute(
            "INSERT INTO bookings (id, tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
            "state, created_by) VALUES (%s, %s, %s, %s, %s, %s, %s, 'confirmed', 'agent')",
            (
                booking_id,
                tenant_id,
                customer_id,
                service_id,
                conversation_id,
                datetime.now(timezone.utc),
                datetime.now(timezone.utc) + timedelta(hours=1),
            ),
        )
        conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, booking_id, purpose, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, %s, 'confirm_approve', %s, 'pending_approval')",
            (tenant_id, conversation_id, booking_id, Jsonb([{"text": "hi", "source": "generated", "at": "2026-01-01T00:00:00Z"}])),
        )
        conn.execute(
            'INSERT INTO flow_steps (id, tenant_id, "order", key, enabled) VALUES (gen_random_uuid(), %s, 1, %s, true)',
            (tenant_id, "greeting"),
        )
        conn.execute(
            "INSERT INTO availability_rules (id, tenant_id, weekday, start_time, end_time) "
            "VALUES (gen_random_uuid(), %s, 0, '09:00', '18:00')",
            (tenant_id,),
        )
        conn.execute(
            "INSERT INTO availability_exceptions (id, tenant_id, date_from, date_to, kind) "
            "VALUES (gen_random_uuid(), %s, '2026-12-25', '2026-12-25', 'closed')",
            (tenant_id,),
        )
        conn.execute(
            "INSERT INTO push_tokens (id, tenant_id, expo_push_token, platform) VALUES (gen_random_uuid(), %s, 'tok1', 'ios')",
            (tenant_id,),
        )
        conn.execute("INSERT INTO wa_sessions (tenant_id, status) VALUES (%s, 'disconnected')", (tenant_id,))

    return cognito_sub


def _event(cognito_sub, path, method="GET", body=None):
    event = {"path": path, "httpMethod": method, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}
    if body is not None:
        event["body"] = body
    return event


def test_build_tenant_export_includes_every_table(db_conn):
    tenant_id = uuid.uuid4()
    _seed_full_tenant(db_conn, tenant_id)

    export = build_tenant_export(db_conn, str(tenant_id))

    assert export["tenant"]["business_name"] == "Chez Test"
    assert len(export["customers"]) == 1
    assert len(export["conversations"]) == 1
    assert len(export["messages"]) == 1
    assert len(export["bookings"]) == 1
    assert len(export["services"]) == 1
    assert len(export["flow_steps"]) == 1
    assert len(export["availability_rules"]) == 1
    assert len(export["availability_exceptions"]) == 1


def test_build_tenant_export_only_includes_its_own_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_full_tenant(db_conn, tenant_id)
    _seed_full_tenant(db_conn, other_tenant_id, business_name="Other Salon")

    export = build_tenant_export(db_conn, str(tenant_id))

    assert export["tenant"]["business_name"] == "Chez Test"
    assert len(export["customers"]) == 1


def test_handle_export_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_full_tenant(db_conn, tenant_id)

    result = handle_export_request(db_conn, _event(cognito_sub, "/export"))

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["tenant"]["business_name"] == "Chez Test"


def test_handle_export_request_rejects_unlinked_user(db_conn):
    result = handle_export_request(db_conn, _event("no-such-sub", "/export"))

    assert result["statusCode"] == 403


def test_delete_all_tenant_data_removes_everything(db_conn):
    tenant_id = uuid.uuid4()
    _seed_full_tenant(db_conn, tenant_id)

    delete_all_tenant_data(db_conn, str(tenant_id), "Chez Test")

    with tenant_scope(db_conn, tenant_id):
        for table in [
            "customers",
            "conversations",
            "messages",
            "bookings",
            "drafts",
            "services",
            "flow_steps",
            "availability_rules",
            "availability_exceptions",
            "push_tokens",
            "wa_sessions",
        ]:
            row = db_conn.execute(f"SELECT count(*) FROM {table} WHERE tenant_id = %s", (tenant_id,)).fetchone()  # noqa: S608
            assert row[0] == 0, f"{table} still has rows"

    tenant_row = db_conn.execute("SELECT id FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    assert tenant_row is None


def test_delete_all_tenant_data_leaves_an_audit_trail_that_survives_the_deletion(db_conn):
    tenant_id = uuid.uuid4()
    _seed_full_tenant(db_conn, tenant_id)

    delete_all_tenant_data(db_conn, str(tenant_id), "Chez Test")

    with tenant_scope(db_conn, tenant_id):
        row = db_conn.execute(
            "SELECT actor, action, entity, before FROM audit_log WHERE tenant_id = %s", (tenant_id,)
        ).fetchone()
    assert row == ("provider", "tenant_deleted", "tenant", {"business_name": "Chez Test"})


def test_delete_all_tenant_data_does_not_touch_another_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_full_tenant(db_conn, tenant_id)
    _seed_full_tenant(db_conn, other_tenant_id, business_name="Other Salon")

    delete_all_tenant_data(db_conn, str(tenant_id), "Chez Test")

    other_tenant_row = db_conn.execute("SELECT business_name FROM tenants WHERE id = %s", (other_tenant_id,)).fetchone()
    assert other_tenant_row == ("Other Salon",)
    with tenant_scope(db_conn, other_tenant_id):
        other_customers = db_conn.execute("SELECT count(*) FROM customers WHERE tenant_id = %s", (other_tenant_id,)).fetchone()
    assert other_customers[0] == 1


def test_handle_data_deletion_request_requires_matching_confirmation(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_full_tenant(db_conn, tenant_id)

    result = handle_data_deletion_request(
        db_conn, _event(cognito_sub, "/data-deletion", method="POST", body=json.dumps({"confirm_business_name": "Wrong Name"}))
    )

    assert result["statusCode"] == 400
    tenant_row = db_conn.execute("SELECT id FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    assert tenant_row is not None


def test_handle_data_deletion_request_requires_confirmation_field(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_full_tenant(db_conn, tenant_id)

    result = handle_data_deletion_request(db_conn, _event(cognito_sub, "/data-deletion", method="POST", body="{}"))

    assert result["statusCode"] == 400


def test_handle_data_deletion_request_deletes_when_confirmation_matches(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_full_tenant(db_conn, tenant_id, business_name="Chez Test")

    result = handle_data_deletion_request(
        db_conn, _event(cognito_sub, "/data-deletion", method="POST", body=json.dumps({"confirm_business_name": "Chez Test"}))
    )

    assert result["statusCode"] == 200
    body = json.loads(result["body"])
    assert body["status"] == "deleted"
    tenant_row = db_conn.execute("SELECT id FROM tenants WHERE id = %s", (tenant_id,)).fetchone()
    assert tenant_row is None
