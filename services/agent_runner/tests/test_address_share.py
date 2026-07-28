import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from agent_runner.address_share import send_address_followup_if_private


def _seed(conn, tenant_id, conversation_id, customer_id, *, visibility, address, access_info=None):
    # `address` is the whole studio street line (structured city/zip left
    # blank); the shared formatter renders it as-is.
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone, "
            "address_visibility, addr_street, addr_access_txt) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris', %s, %s, %s)",
            (tenant_id, Jsonb(["fr"]), visibility, address, access_info),
        )
        conn.execute(
            "INSERT INTO customers (id, tenant_id, phone_number) VALUES (%s, %s, '+33600000001')",
            (customer_id, tenant_id),
        )
        conn.execute(
            "INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES (%s, %s, %s, 'fr')",
            (conversation_id, tenant_id, customer_id),
        )


def _draft(conn, tenant_id, conversation_id, path_chosen):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "INSERT INTO drafts (id, tenant_id, conversation_id, purpose, path_chosen, versions, status) "
            "VALUES (gen_random_uuid(), %s, %s, 'confirm_approve', %s, %s, 'sent') RETURNING id",
            (tenant_id, conversation_id, path_chosen, Jsonb([{"text": "Parfait !", "source": "generated"}])),
        ).fetchone()[0]


def _messages(conn, tenant_id, conversation_id):
    with tenant_scope(conn, tenant_id):
        return conn.execute(
            "SELECT content FROM messages WHERE tenant_id = %s AND conversation_id = %s AND author = 'agent'",
            (tenant_id, conversation_id),
        ).fetchall()


def test_private_approved_confirmation_sends_address_followup(db_conn):
    tenant_id, conversation_id, customer_id = (uuid.uuid4() for _ in range(3))
    _seed(db_conn, tenant_id, conversation_id, customer_id, visibility="private",
          address="12 rue de la Paix", access_info="Code 1234")
    draft_id = _draft(db_conn, tenant_id, conversation_id, "approve")

    sent = []
    with tenant_scope(db_conn, tenant_id):
        message_id = send_address_followup_if_private(
            db_conn, lambda t, c, m, text: sent.append((t, c, m, text)), str(tenant_id), str(draft_id)
        )

    assert message_id is not None
    assert len(sent) == 1
    assert sent[0][3] == "12 rue de la Paix\n\nCode 1234"
    contents = [r[0] for r in _messages(db_conn, tenant_id, conversation_id)]
    assert "12 rue de la Paix\n\nCode 1234" in contents
    with tenant_scope(db_conn, tenant_id):
        kind = db_conn.execute(
            "SELECT kind FROM messages WHERE id = %s AND tenant_id = %s", (message_id, tenant_id)
        ).fetchone()[0]
    assert kind == "address"


def test_private_without_access_info_sends_only_address(db_conn):
    tenant_id, conversation_id, customer_id = (uuid.uuid4() for _ in range(3))
    _seed(db_conn, tenant_id, conversation_id, customer_id, visibility="private", address="12 rue de la Paix")
    draft_id = _draft(db_conn, tenant_id, conversation_id, "approve")

    sent = []
    with tenant_scope(db_conn, tenant_id):
        send_address_followup_if_private(
            db_conn, lambda t, c, m, text: sent.append(text), str(tenant_id), str(draft_id)
        )

    assert sent == ["12 rue de la Paix"]


def test_public_mode_does_not_auto_send(db_conn):
    tenant_id, conversation_id, customer_id = (uuid.uuid4() for _ in range(3))
    _seed(db_conn, tenant_id, conversation_id, customer_id, visibility="public", address="12 rue de la Paix")
    draft_id = _draft(db_conn, tenant_id, conversation_id, "approve")

    sent = []
    with tenant_scope(db_conn, tenant_id):
        message_id = send_address_followup_if_private(
            db_conn, lambda *a: sent.append(a), str(tenant_id), str(draft_id)
        )

    assert message_id is None
    assert sent == []


def test_private_with_no_address_configured_sends_nothing(db_conn):
    tenant_id, conversation_id, customer_id = (uuid.uuid4() for _ in range(3))
    _seed(db_conn, tenant_id, conversation_id, customer_id, visibility="private", address=None)
    draft_id = _draft(db_conn, tenant_id, conversation_id, "approve")

    sent = []
    with tenant_scope(db_conn, tenant_id):
        message_id = send_address_followup_if_private(
            db_conn, lambda *a: sent.append(a), str(tenant_id), str(draft_id)
        )

    assert message_id is None
    assert sent == []


def test_non_approval_draft_sends_nothing(db_conn):
    tenant_id, conversation_id, customer_id = (uuid.uuid4() for _ in range(3))
    _seed(db_conn, tenant_id, conversation_id, customer_id, visibility="private", address="12 rue de la Paix")
    draft_id = _draft(db_conn, tenant_id, conversation_id, "reject")

    sent = []
    with tenant_scope(db_conn, tenant_id):
        message_id = send_address_followup_if_private(
            db_conn, lambda *a: sent.append(a), str(tenant_id), str(draft_id)
        )

    assert message_id is None
    assert sent == []
