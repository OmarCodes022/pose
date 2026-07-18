"""Tenant-scoped DB access, implementing the RLS enforcement point
described in SPEC.md §8.2 / §12.

Every tenant-scoped table has RLS policies keyed on
`current_setting('app.tenant_id')`. `tenant_scope()` is the single
place that sets it, so no service can accidentally query a table
without scoping - forgetting to call it just returns zero rows rather
than another tenant's data, but it must still always be called.
"""
import contextlib
import os
from collections.abc import Iterator

import psycopg

from . import config


def _connection_string() -> str:
    # DATABASE_URL wins for local dev; deployed environments resolve
    # the URL from SSM via config.get_db_url().
    return os.environ.get("DATABASE_URL") or config.get_db_url()


@contextlib.contextmanager
def get_connection() -> Iterator[psycopg.Connection]:
    with psycopg.connect(_connection_string()) as conn:
        yield conn


@contextlib.contextmanager
def tenant_scope(conn: psycopg.Connection, tenant_id: str) -> Iterator[psycopg.Connection]:
    """Scope all queries on `conn` to `tenant_id` for the duration of one transaction.

    Uses set_config(..., is_local=true) rather than `SET LOCAL app.tenant_id = %s`
    because SET does not support bound parameters; set_config is a regular
    function call and does, so tenant_id stays parameterized.
    """
    with conn.transaction():
        conn.execute("SELECT set_config('app.tenant_id', %s, true)", (str(tenant_id),))
        yield conn
