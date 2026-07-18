import uuid
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.conversation_routes import handle_list_conversations_request, list_conversations


def _seed_tenant(conn, tenant_id):
    cognito_sub = f"sub-{uuid.uuid4()}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, cognito_sub) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s)",
            (tenant_id, Jsonb(["fr"]), cognito_sub),
        )
    return cognito_sub


def _seed_conversation(conn, tenant_id, conversation_id, customer_name, unread_count=0, ai_status="auto", last_message_at=None):
    customer_id = uuid.uuid4()
    # Unique phone number per customer - customers.phone_number is
    # UNIQUE(tenant_id, phone_number), and a fixed literal collides once
    # a test seeds more than one customer for the same tenant.
    phone_number = f"+336{str(uuid.uuid4().int)[:8]}"
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number, display_name) VALUES (%s, %s, %s, %s)",
            (customer_id, tenant_id, phone_number, customer_name),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language, ai_status, unread_count, last_message_at) "
            "VALUES (%s, %s, %s, 'fr', %s, %s, %s)",
            (conversation_id, tenant_id, customer_id, ai_status, unread_count, last_message_at),
        )
    return customer_id


def _insert_message(conn, tenant_id, conversation_id, content, sent_at, author="customer"):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO messages (id, tenant_id, conversation_id, author, kind, content, sent_at) "
            "VALUES (gen_random_uuid(), %s, %s, %s, 'text', %s, %s)",
            (tenant_id, conversation_id, author, content, sent_at),
        )


def _event(cognito_sub, path="/conversations"):
    return {"path": path, "requestContext": {"authorizer": {"claims": {"sub": cognito_sub}}}}


def test_list_conversations_returns_customer_name_and_last_message(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    conversation_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    _seed_conversation(db_conn, tenant_id, conversation_id, "Jamal", unread_count=2, last_message_at=now)
    _insert_message(db_conn, tenant_id, conversation_id, "salut, dispo demain ?", now - timedelta(minutes=5))
    _insert_message(db_conn, tenant_id, conversation_id, "dispo a 15h ?", now)

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert len(result) == 1
    assert result[0]["customer_name"] == "Jamal"
    assert result[0]["last_message_preview"] == "dispo a 15h ?"
    assert result[0]["unread_count"] == 2
    assert result[0]["ai_status"] == "auto"


def test_list_conversations_orders_most_recent_first(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    now = datetime.now(timezone.utc)
    older_id, newer_id = uuid.uuid4(), uuid.uuid4()
    _seed_conversation(db_conn, tenant_id, older_id, "Older", last_message_at=now - timedelta(hours=1))
    _seed_conversation(db_conn, tenant_id, newer_id, "Newer", last_message_at=now)

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert [c["customer_name"] for c in result] == ["Newer", "Older"]


def test_list_conversations_only_returns_this_tenant(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)
    _seed_conversation(db_conn, tenant_id, uuid.uuid4(), "Mine")
    _seed_conversation(db_conn, other_tenant_id, uuid.uuid4(), "Not mine")

    with tenant_scope(db_conn, tenant_id):
        result = list_conversations(db_conn, str(tenant_id))

    assert [c["customer_name"] for c in result] == ["Mine"]


def test_handle_list_conversations_request_happy_path(db_conn):
    tenant_id = uuid.uuid4()
    cognito_sub = _seed_tenant(db_conn, tenant_id)
    _seed_conversation(db_conn, tenant_id, uuid.uuid4(), "Jamal")

    result = handle_list_conversations_request(db_conn, _event(cognito_sub))

    assert result["statusCode"] == 200


def test_handle_list_conversations_request_rejects_unauthenticated(db_conn):
    event = _event(cognito_sub=None)
    event["requestContext"] = {}
    result = handle_list_conversations_request(db_conn, event)
    assert result["statusCode"] == 401


def test_handle_list_conversations_request_rejects_unlinked_user(db_conn):
    result = handle_list_conversations_request(db_conn, _event("no-such-sub"))
    assert result["statusCode"] == 403
