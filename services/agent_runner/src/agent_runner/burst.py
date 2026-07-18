"""Burst collection (SPEC.md section 11.3): coalesces rapid successive
messages from the same customer into one agent call, so "salut / t la?
/ c bon pour 15h?" gets one coherent reply instead of three.

Each inbound SQS record still triggers its own Lambda invocation, so
this is not a scheduler - it is a cheap "am I the latest message for
this conversation" check. If not, this invocation exits without
calling the agent at all: whichever invocation IS the latest loads the
full unprocessed backlog and replies once for the whole burst.
"""
from __future__ import annotations

from datetime import datetime

import psycopg


def is_latest_unprocessed_message(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, message_sent_at: datetime
) -> bool:
    """True if no customer message newer than `message_sent_at` has
    already arrived for this conversation - i.e. this invocation should
    proceed and call the agent. False means a newer message is already
    in, and that invocation (or a later one) will handle the batch."""
    row = conn.execute(
        "SELECT 1 FROM messages WHERE tenant_id = %s AND conversation_id = %s AND author = 'customer' "
        "AND sent_at > %s LIMIT 1",
        (tenant_id, conversation_id, message_sent_at),
    ).fetchone()
    return row is None


def last_agent_reply_at(conn: psycopg.Connection, tenant_id: str, conversation_id: str) -> datetime | None:
    row = conn.execute(
        "SELECT MAX(sent_at) FROM messages WHERE tenant_id = %s AND conversation_id = %s AND author = 'agent'",
        (tenant_id, conversation_id),
    ).fetchone()
    return row[0] if row else None


def collect_unprocessed_messages(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, since: datetime | None
) -> list[dict]:
    """All customer messages after the conversation last agent reply
    (or all of them, if the agent has never replied yet), oldest first -
    the batch the agent should respond to as one coherent turn."""
    if since is None:
        rows = conn.execute(
            "SELECT content, sent_at FROM messages WHERE tenant_id = %s AND conversation_id = %s "
            "AND author = 'customer' ORDER BY sent_at ASC",
            (tenant_id, conversation_id),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT content, sent_at FROM messages WHERE tenant_id = %s AND conversation_id = %s "
            "AND author = 'customer' AND sent_at > %s ORDER BY sent_at ASC",
            (tenant_id, conversation_id, since),
        ).fetchall()
    return [{"content": content, "sent_at": sent_at} for content, sent_at in rows]
