"""Outbound language validation gate (SPEC.md section 2.3.4).

Runs after the agent produces a reply: if the reply is not written in
active_language, one retry is attempted with an explicit correction
turn appended. A second failure never reaches the customer - it is
escalated to a `drafts` row for the provider instead. A wrong-language
message never reaches a customer.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from shared.language import LanguageGate

from .bedrock_client import ConverseClient, ToolExecutor


@dataclass
class GateResult:
    text: str | None  # safe to send; None means it was escalated instead
    retried: bool = False
    escalated: bool = False


def validate_outbound(
    client: ConverseClient,
    gate: LanguageGate,
    system_blocks: list[dict[str, Any]],
    messages: list[dict[str, Any]],
    tool_executor: ToolExecutor,
    active_language: str,
    initial_text: str,
) -> GateResult:
    if gate.matches(initial_text, active_language):
        return GateResult(text=initial_text)

    correction_messages = [*messages, _correction_turn(active_language)]
    retry_result = client.call_with_tools(system_blocks, correction_messages, tool_executor)

    if gate.matches(retry_result.text, active_language):
        return GateResult(text=retry_result.text, retried=True)

    return GateResult(text=None, retried=True, escalated=True)


def write_language_gate_draft(
    conn: psycopg.Connection, tenant_id: str, conversation_id: str, attempted_text: str
) -> str:
    """Writes the drafts row a second outbound language-gate failure
    escalates to, returning the new draft id."""
    row = conn.execute(
        "INSERT INTO drafts (id, tenant_id, conversation_id, purpose, versions, status) "
        "VALUES (gen_random_uuid(), %s, %s, 'language_gate', %s, 'pending_approval') RETURNING id",
        (
            tenant_id,
            conversation_id,
            Jsonb([{"text": attempted_text, "source": "generated", "at": _now_iso()}]),
        ),
    ).fetchone()
    return str(row[0])


def _correction_turn(active_language: str) -> dict[str, Any]:
    return {
        "role": "user",
        "content": [
            {
                "text": (
                    f"Your last reply was not written in {active_language}. Rewrite it, "
                    f"replying ONLY in {active_language}, never any other language."
                )
            }
        ],
    }


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
