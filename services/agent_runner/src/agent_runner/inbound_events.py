"""Non-text inbound events the Baileys worker routes onto the inbound
queue (B1 messaging extras). The worker cannot write the messages tables
directly (SPEC.md section 8.2), so it hands these to agent_runner:

- **Reaction** (`kind='reaction'`): a customer reacted to one of our (or
  their own) messages. The envelope reuses the inbound shape with
  `wa_message_id` = the TARGET message being reacted to (mirroring the
  outbound react envelope, where wa_message_id is likewise the target)
  and `content` = the emoji ('' means the customer removed it). We upsert
  it into message_reactions as actor='customer'.

- **Missed call** (`kind='system'`, `content='missed_call'`): a Baileys
  `call` event we did not answer. Recorded as a system messages row so
  the conversation can render a missed-call card.

Both assume the caller already holds tenant_scope(conn, tenant_id), like
the rest of the inbound path.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

import psycopg

from .inbound import resolve_conversation

MISSED_CALL_MARKER = "missed_call"


def capture_inbound_reaction(conn: psycopg.Connection, tenant_id: str, message: dict[str, Any]) -> dict[str, Any]:
    """Record (or remove) a customer's reaction to a message we know about.
    Keyed by the target message's wa_message_id; if we never stored that
    message there is nothing to attach the reaction to, so we skip it.
    """
    target_wa_message_id = message["wa_message_id"]
    emoji = message.get("content") or ""

    row = conn.execute(
        "SELECT id, conversation_id FROM messages WHERE tenant_id = %s AND wa_message_id = %s",
        (tenant_id, target_wa_message_id),
    ).fetchone()
    if row is None:
        return {"status": "reaction_target_unknown", "wa_message_id": target_wa_message_id}
    message_id, conversation_id = row

    if emoji == "":
        conn.execute(
            "DELETE FROM message_reactions WHERE tenant_id = %s AND message_id = %s AND actor = 'customer'",
            (tenant_id, message_id),
        )
        return {"status": "reaction_removed", "conversation_id": str(conversation_id), "message_id": str(message_id)}

    conn.execute(
        "INSERT INTO message_reactions (tenant_id, message_id, actor, emoji, wa_message_id) "
        "VALUES (%s, %s, 'customer', %s, %s) "
        "ON CONFLICT (message_id, actor) DO UPDATE SET emoji = EXCLUDED.emoji, "
        "wa_message_id = EXCLUDED.wa_message_id, updated_at = now()",
        (tenant_id, message_id, emoji, message.get("reaction_wa_message_id")),
    )
    return {
        "status": "reaction_recorded",
        "conversation_id": str(conversation_id),
        "message_id": str(message_id),
        "emoji": emoji,
    }


def record_missed_call(conn: psycopg.Connection, tenant_id: str, message: dict[str, Any]) -> dict[str, Any]:
    """Record a missed call as a system messages row and bump conversation
    recency/unread, idempotently on wa_message_id (a duplicate queue
    delivery inserts nothing).
    """
    from_phone_number = message["from_phone_number"]
    sent_at = datetime.fromisoformat(message["sent_at"])
    wa_message_id = message.get("wa_message_id")

    conversation_id = resolve_conversation(conn, tenant_id, from_phone_number)
    inserted = conn.execute(
        "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, sent_at) "
        "VALUES (gen_random_uuid(), %s, %s, %s, 'customer', 'system', %s, %s) ON CONFLICT DO NOTHING",
        (tenant_id, conversation_id, wa_message_id, MISSED_CALL_MARKER, sent_at),
    )
    if inserted.rowcount > 0:
        conn.execute(
            "UPDATE conversations SET last_message_at = GREATEST(last_message_at, %s), "
            "unread_count = unread_count + 1 WHERE tenant_id = %s AND id = %s",
            (sent_at, tenant_id, conversation_id),
        )
        return {"status": "missed_call_recorded", "conversation_id": str(conversation_id), "inserted": True}
    return {"status": "missed_call_duplicate", "conversation_id": str(conversation_id), "inserted": False}
