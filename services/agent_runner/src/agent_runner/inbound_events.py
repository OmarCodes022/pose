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

- **Owner-sent** (`from_me=True`): a message the owner typed to a customer
  from their OWN WhatsApp app (not through posé). Recorded as author=
  'provider' with NO AI reply. posé's own sends are also fromMe and echo
  back on this path, so they are deduped (see record_owner_sent_message).

- **Read sync** (`type='read_sync'`): the owner READ a chat on their own
  WhatsApp, which WhatsApp synced to the linked worker (chats.update,
  unreadCount 0). We clear that conversation's unread state - the mirror of
  posé's own mark-read going the other way (see clear_conversation_unread).

All assume the caller already holds tenant_scope(conn, tenant_id), like
the rest of the inbound path.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

import psycopg

from .inbound import resolve_conversation

MISSED_CALL_MARKER = "missed_call"

# How far back a not-yet-id'd agent send counts as the origin of a fromMe
# echo (see record_owner_sent_message dedup). Wide enough to cover the SQS
# round-trip of the send-result queue, narrow enough that a genuine owner
# message repeating recent agent text is not mistaken for the echo.
_OWNER_SEND_ECHO_WINDOW = "10 minutes"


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


def clear_conversation_unread(conn: psycopg.Connection, tenant_id: str, message: dict[str, Any]) -> dict[str, Any]:
    """Phone -> app read sync: the owner read this chat on their own WhatsApp
    (Baileys chats.update, unreadCount 0), so clear posé's unread state for the
    conversation the worker already resolved from the chat jid.

    Zeroes unread_count AND clears the manual unread_marked flag, so neither the
    count badge nor the mark-unread dot lingers after the owner has plainly seen
    the chat (the app derives "unread" from unread_count > 0 OR unread_marked).

    One-way and idempotent: this never sends an outbound read receipt (the phone
    already read it - the opposite direction from handle_mark_read_request, which
    goes app -> phone), and the WHERE guard makes clearing an already-read
    conversation a true no-op that reports cleared=False (so the caller skips a
    pointless live-refresh notification). A conversation_id the row does not match
    (unknown/other tenant) simply clears nothing.
    """
    conversation_id = message["conversation_id"]
    updated = conn.execute(
        "UPDATE conversations SET unread_count = 0, unread_marked = false "
        "WHERE tenant_id = %s AND id = %s AND (unread_count <> 0 OR unread_marked)",
        (tenant_id, conversation_id),
    )
    if updated.rowcount > 0:
        return {"status": "unread_cleared", "conversation_id": str(conversation_id), "cleared": True}
    return {"status": "unread_already_clear", "conversation_id": str(conversation_id), "cleared": False}


def record_owner_sent_message(conn: psycopg.Connection, tenant_id: str, message: dict[str, Any]) -> dict[str, Any]:
    """Record a message the owner sent to a customer from their own WhatsApp
    app (envelope from_me=True) as author='provider'. No AI reply runs for it.

    Dedup - posé's OWN sends are also fromMe and echo back on this same path,
    so they must not double-insert. Two guards, matched before inserting:

    1. Steady state: a row already carries this wa_message_id. That is either
       a posé send whose send-result queue already stamped the id onto its
       'agent' row, or a duplicate delivery of this very echo. The partial
       UNIQUE(tenant_id, wa_message_id) index also backs this via ON CONFLICT.

    2. The race: the fromMe echo can arrive BEFORE the send-result queue fills
       in the agent row's wa_message_id (it is NULL in that window). The echo
       would then slip past guard 1 and, worse, later collide when send-result
       tries to set that same id on the agent row. So we also skip when a
       recent 'agent' row has identical content and no wa_message_id yet. Once
       send-result stamps the id (seconds later) guard 1 takes over, so this
       content match only bites inside the brief pre-id window.

    Anything not matched is a genuine owner message and is inserted. The
    partial index means ON CONFLICT must name its predicate to infer it.
    """
    from_phone_number = message["from_phone_number"]
    wa_message_id = message.get("wa_message_id")
    content = message.get("content") or ""
    kind = message.get("kind", "text")
    media_s3_key = message.get("media_s3_key")
    # Inbox media preview (issue #10): the owner can also send a voice note or a
    # document from their own phone, so carry the same duration/file-name fields
    # the customer inbound path records.
    media_duration_sec = message.get("media_duration_sec")
    media_filename = message.get("media_filename")
    sent_at = datetime.fromisoformat(message["sent_at"])

    conversation_id = resolve_conversation(conn, tenant_id, from_phone_number)

    duplicate = conn.execute(
        "SELECT 1 FROM messages WHERE tenant_id = %s AND ("
        "  (wa_message_id IS NOT NULL AND wa_message_id = %s)"
        "  OR (author = 'agent' AND content = %s AND wa_message_id IS NULL "
        f"      AND sent_at > now() - interval '{_OWNER_SEND_ECHO_WINDOW}')"
        ") LIMIT 1",
        (tenant_id, wa_message_id, content),
    ).fetchone()
    if duplicate is not None:
        return {"status": "owner_sent_duplicate", "conversation_id": str(conversation_id), "inserted": False}

    inserted = conn.execute(
        "INSERT INTO messages (id, tenant_id, conversation_id, wa_message_id, author, kind, content, media_s3_key, "
        "media_duration_sec, media_filename, sent_at) "
        "VALUES (gen_random_uuid(), %s, %s, %s, 'provider', %s, %s, %s, %s, %s, %s) "
        "ON CONFLICT (tenant_id, wa_message_id) WHERE wa_message_id IS NOT NULL DO NOTHING",
        (tenant_id, conversation_id, wa_message_id, kind, content, media_s3_key, media_duration_sec, media_filename, sent_at),
    )
    if inserted.rowcount > 0:
        # Phone -> app read sync (issue #1): the owner replying to this chat from
        # their OWN WhatsApp is definitive proof they have seen it, so clear the
        # unread state here too. This is the reliable fallback for the read sync:
        # the chats.update/unreadCount-0 signal a bare read would need is driven
        # by WhatsApp app-state sync, which fails to decode on this account
        # (CloudWatch: "regular_low blocked on missing key ... parking after 2
        # attempts") and is further suppressed by the owner's read-receipts-OFF
        # setting - so a read WITHOUT a reply may not clear (documented limit).
        # Zero both the count and the manual mark, mirroring clear_conversation_
        # unread and the app's own mark-read. bump recency in the same statement.
        conn.execute(
            "UPDATE conversations SET last_message_at = GREATEST(last_message_at, %s), "
            "unread_count = 0, unread_marked = false "
            "WHERE tenant_id = %s AND id = %s",
            (sent_at, tenant_id, conversation_id),
        )
        return {"status": "owner_sent_recorded", "conversation_id": str(conversation_id), "inserted": True}
    return {"status": "owner_sent_duplicate", "conversation_id": str(conversation_id), "inserted": False}
