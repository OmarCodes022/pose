import uuid

from psycopg.types.json import Jsonb
from shared.db import tenant_scope

from api.rate_limit import check_and_increment


def _seed_tenant(conn, tenant_id):
    with tenant_scope(conn, tenant_id):
        conn.execute(
            "INSERT INTO tenants (id, business_name, languages, default_language, timezone) "
            "VALUES (%s, 'Chez Test', %s, 'fr', 'Europe/Paris')",
            (tenant_id, Jsonb(["fr"])),
        )


def test_allows_requests_within_the_limit(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    for _ in range(3):
        assert check_and_increment(db_conn, str(tenant_id), "send_message", limit=3, window_seconds=60) is True


def test_rejects_once_the_limit_is_exceeded(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    for _ in range(3):
        check_and_increment(db_conn, str(tenant_id), "send_message", limit=3, window_seconds=60)

    assert check_and_increment(db_conn, str(tenant_id), "send_message", limit=3, window_seconds=60) is False


def test_tracks_each_action_independently(db_conn):
    tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)

    for _ in range(3):
        check_and_increment(db_conn, str(tenant_id), "send_message", limit=3, window_seconds=60)

    assert check_and_increment(db_conn, str(tenant_id), "media_upload", limit=3, window_seconds=60) is True


def test_tracks_each_tenant_independently(db_conn):
    tenant_id = uuid.uuid4()
    other_tenant_id = uuid.uuid4()
    _seed_tenant(db_conn, tenant_id)
    _seed_tenant(db_conn, other_tenant_id)

    for _ in range(3):
        check_and_increment(db_conn, str(tenant_id), "send_message", limit=3, window_seconds=60)

    assert check_and_increment(db_conn, str(other_tenant_id), "send_message", limit=3, window_seconds=60) is True
