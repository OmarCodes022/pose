"""WebSocket fan-out (SPEC.md section 10: "WebSocket for live
inbox/thread updates"). Unlike push (push.py), every event broadcasts
here - there is no fixed allow-list, since a connected client only
gets messages while the app is actually open and looking at it, the
same posture a plain query refetch would have had.
"""
from __future__ import annotations

from typing import Protocol

import psycopg

from .push import NotifMessage


class StaleConnectionError(Exception):
    """Raised by a WsBroadcaster when the connection is already gone
    (API Gateway's GoneException) - the caller cleans up the row."""


class WsBroadcaster(Protocol):
    def __call__(self, connection_id: str, message: NotifMessage) -> None: ...


def fetch_connection_ids(conn: psycopg.Connection, tenant_id: str) -> list[str]:
    rows = conn.execute("SELECT connection_id FROM ws_connections WHERE tenant_id = %s", (tenant_id,)).fetchall()
    return [row[0] for row in rows]


def broadcast(conn: psycopg.Connection, sender: WsBroadcaster, message: NotifMessage) -> int:
    connection_ids = fetch_connection_ids(conn, message.tenant_id)
    delivered = 0
    for connection_id in connection_ids:
        try:
            sender(connection_id, message)
            delivered += 1
        except StaleConnectionError:
            conn.execute("DELETE FROM ws_connections WHERE connection_id = %s", (connection_id,))
    return delivered
