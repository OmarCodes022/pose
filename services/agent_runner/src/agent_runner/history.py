"""Conversation history replay for the agent call (SPEC.md section 7.2).

Before this module existed, the model received ONLY the newest
unprocessed customer batch as its entire message list: no prior agent
replies, no earlier customer turns (and conversations.summary has no
writer). Every invocation therefore looked like a brand-new
conversation, so the agent re-greeted and re-proposed services in a
loop instead of advancing the flow. This rebuilds the real transcript
in Bedrock converse shape: customer rows become user turns, agent and
provider rows become assistant turns, capped to the most recent window.
"""
from __future__ import annotations

from typing import Any

import psycopg

HISTORY_LIMIT = 40

_ROLE_BY_AUTHOR = {"customer": "user", "agent": "assistant", "provider": "assistant"}


def load_conversation_history(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, limit: int = HISTORY_LIMIT
) -> list[dict[str, Any]]:
    """The conversation's last `limit` visible messages as converse-shaped
    turns, oldest first. Must run inside shared.db.tenant_scope. Soft-deleted
    rows and system markers (missed calls) are excluded - they are UI
    artifacts, not dialogue."""
    rows = conn.execute(
        "SELECT author, kind, content FROM ("
        "  SELECT author, kind, content, sent_at FROM messages "
        "  WHERE tenant_id = %s AND conversation_id = %s "
        "  AND deleted_at IS NULL AND kind != 'system' "
        "  ORDER BY sent_at DESC LIMIT %s"
        ") recent ORDER BY sent_at ASC",
        (tenant_id, conversation_id, limit),
    ).fetchall()
    return build_conversation_messages(rows)


def build_conversation_messages(rows: list[tuple[Any, ...]]) -> list[dict[str, Any]]:
    """Maps (author, kind, content) rows to alternating converse turns.

    - customer -> user; agent/provider -> assistant (both speak for the
      business side of the chat).
    - Consecutive same-role rows merge into one turn (the converse API
      requires alternating roles).
    - Media rows without text become a "[<kind> message]" placeholder so
      the model knows something was sent; empty text rows are dropped.
    - Leading assistant turns are dropped (the first message must be a
      user turn), which can happen when the cap window starts mid-burst.
    """
    turns: list[tuple[str, list[str]]] = []
    for author, kind, content in rows:
        role = _ROLE_BY_AUTHOR.get(author)
        if role is None:
            continue
        text = (content or "").strip()
        if not text:
            if kind == "text":
                continue
            text = f"[{kind} message]"
        if turns and turns[-1][0] == role:
            turns[-1][1].append(text)
        else:
            turns.append((role, [text]))

    while turns and turns[0][0] != "user":
        turns.pop(0)

    return [{"role": role, "content": [{"text": "\n".join(texts)}]} for role, texts in turns]
