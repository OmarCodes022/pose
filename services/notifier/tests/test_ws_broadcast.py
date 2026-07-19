import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from notifier.push import NotifMessage
from notifier.ws_broadcast import StaleConnectionError, broadcast, fetch_connection_ids


def _seed_tenant_with_connections(conn, tenant_id, connection_ids):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )
    for connection_id in connection_ids:
        conn.execute("INSERT INTO ws_connections (connection_id, tenant_id) VALUES (%s, %s)", (connection_id, tenant_id))


def test_fetch_connection_ids_returns_only_this_tenant_connections(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant_with_connections(db_conn, tenant_id, ["conn-a", "conn-b"])
    _seed_tenant_with_connections(db_conn, other_tenant_id, ["conn-c"])

    assert set(fetch_connection_ids(db_conn, str(tenant_id))) == {"conn-a", "conn-b"}


def test_broadcast_sends_to_every_open_connection(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_connections(db_conn, tenant_id, ["conn-a", "conn-b"])

    sent = []
    count = broadcast(db_conn, lambda cid, msg: sent.append((cid, msg)), NotifMessage(str(tenant_id), "message_created", {"conversation_id": "c1"}))

    assert count == 2
    assert {cid for cid, _ in sent} == {"conn-a", "conn-b"}


def test_broadcast_is_a_noop_when_no_connections_open(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_connections(db_conn, tenant_id, [])

    count = broadcast(db_conn, lambda cid, msg: None, NotifMessage(str(tenant_id), "message_created", {}))

    assert count == 0


def test_broadcast_cleans_up_a_stale_connection_and_still_delivers_to_the_rest(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant_with_connections(db_conn, tenant_id, ["conn-a", "conn-stale"])

    def sender(connection_id, message):
        if connection_id == "conn-stale":
            raise StaleConnectionError

    count = broadcast(db_conn, sender, NotifMessage(str(tenant_id), "message_created", {}))

    assert count == 1
    assert fetch_connection_ids(db_conn, str(tenant_id)) == ["conn-a"]
