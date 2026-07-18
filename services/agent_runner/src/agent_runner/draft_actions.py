"""Draft-action consumer (SPEC.md section 6, section 5.3 step 5).

Consumes one draft-actions message and dispatches on `action` to the
matching drafts.py function. This is the only place a provider's
approve/reject/propose/regenerate/send decision actually reaches
Bedrock - api can never call it directly (section 11.5), only enqueue
here, since agent-runner is the only function with Bedrock permission.
"""
from __future__ import annotations

from typing import Any

import psycopg
from shared.db import tenant_scope

from . import drafts
from .bedrock_client import ConverseClient
from .context import load_conversation_context


class DraftActionError(Exception):
    """The action could not be processed - a structured reason safe to
    log and surface back to the provider, never a stack trace."""


def process_draft_action(conn: psycopg.Connection, draft_client: ConverseClient, message: dict[str, Any]) -> dict[str, Any]:
    action = message["action"]
    tenant_id = message["tenant_id"]

    if action == "send":
        with tenant_scope(conn, tenant_id):
            drafts.mark_sent(conn, tenant_id, message["draft_id"], message["final_text"])
        return {"status": "sent", "draft_id": message["draft_id"]}

    conversation_id = message["conversation_id"]
    ctx = load_conversation_context(conn, tenant_id, conversation_id)
    if ctx is None:
        raise DraftActionError(f"unknown conversation: {conversation_id}")

    with tenant_scope(conn, tenant_id):
        if action == "approve":
            result = drafts.approve(
                conn, draft_client, tenant_id, conversation_id, message["booking_id"],
                ctx.system_blocks, ctx.active_language, message.get("previous_draft_id"),
            )
        elif action == "reject":
            result = drafts.reject(
                conn, draft_client, tenant_id, conversation_id, message["booking_id"],
                ctx.system_blocks, ctx.active_language, message.get("previous_draft_id"),
            )
        elif action == "propose":
            result = drafts.propose_new_time(
                conn, draft_client, tenant_id, conversation_id, message["booking_id"], message["new_starts_at"],
                ctx.system_blocks, ctx.active_language, message.get("previous_draft_id"),
            )
        elif action == "regenerate":
            result = drafts.regenerate(
                conn, draft_client, tenant_id, message["draft_id"], message["instruction"],
                ctx.system_blocks, ctx.active_language,
            )
        else:
            raise DraftActionError(f"unknown draft action: {action}")

    status = "draft_regenerated" if action == "regenerate" else "draft_created"
    return {"status": status, "draft_id": result.draft_id, "text": result.text}
