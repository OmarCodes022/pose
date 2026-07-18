"""Confirmation trigger classification (SPEC.md section 5.3 steps 1-2).

A code-level window check runs first: does this conversation's
customer have a booking in awaiting_customer_confirmation right now?
Only if so does a light LLM classification decide confirmation-related
vs unrelated - never the other way around, so a message sent hours
before the window opens can never trigger this path no matter what it
says (section 5.4's "early confirmation does not count" falls out of
this window check for free).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from .bedrock_client import ConverseClient, ConverseResult, ToolResult


@dataclass
class PendingConfirmationBooking:
    booking_id: str
    starts_at: str


@dataclass
class ConfirmationTriggerResult:
    triggered: bool
    draft_id: str | None = None
    draft_text: str | None = None


def find_awaiting_confirmation_booking(
    conn: psycopg.Connection, tenant_id: str, customer_id: str
) -> PendingConfirmationBooking | None:
    row = conn.execute(
        "SELECT id, starts_at FROM bookings WHERE tenant_id = %s AND customer_id = %s "
        "AND state = 'awaiting_customer_confirmation' ORDER BY starts_at LIMIT 1",
        (tenant_id, customer_id),
    ).fetchone()
    if row is None:
        return None
    booking_id, starts_at = row
    return PendingConfirmationBooking(booking_id=str(booking_id), starts_at=starts_at.isoformat())


def classify_confirmation_intent(client: ConverseClient, message_text: str) -> bool:
    """True if `message_text` reads as being about confirming, attending,
    or cancelling the upcoming appointment; False if unrelated. Meant to
    run against a cheap model (section 7.1) - a one-word classification,
    not a conversation, so no tools and a single turn."""
    system_blocks = [
        {
            "text": (
                "Classify the customer message below. Reply with exactly one word: "
                "CONFIRMATION if it is about confirming, attending, or cancelling their "
                "upcoming appointment; UNRELATED for anything else."
            )
        }
    ]
    messages = [{"role": "user", "content": [{"text": message_text}]}]
    result: ConverseResult = client.call_with_tools(system_blocks, messages, tool_executor=_no_tools_executor)
    return result.text.strip().upper().startswith("CONFIRMATION")


def generate_initial_approval_draft(client: ConverseClient, system_blocks: list[dict[str, Any]], active_language: str) -> str:
    """Reuses the same context blocks handler.py already assembled for a
    normal reply (provider profile, customer sheet, flow state) so the
    draft is not written from a blank slate."""
    messages = [
        {
            "role": "user",
            "content": [
                {
                    "text": (
                        f"The customer just confirmed they are coming to their appointment. Write a short, "
                        f"warm acknowledgment reply in {active_language} for the provider to review before it "
                        f"is sent. Do not promise anything beyond acknowledging their confirmation."
                    )
                }
            ],
        }
    ]
    result = client.call_with_tools(system_blocks, messages, tool_executor=_no_tools_executor)
    return result.text


def handle_confirmation_trigger(
    conn: psycopg.Connection,
    classification_client: ConverseClient,
    draft_client: ConverseClient,
    tenant_id: str,
    conversation_id: str,
    customer_id: str,
    message_text: str,
    system_blocks: list[dict[str, Any]],
    active_language: str,
) -> ConfirmationTriggerResult:
    pending = find_awaiting_confirmation_booking(conn, tenant_id, customer_id)
    if pending is None:
        return ConfirmationTriggerResult(triggered=False)

    if not classify_confirmation_intent(classification_client, message_text):
        return ConfirmationTriggerResult(triggered=False)

    # AI auto-pauses on this conversation the moment this is classified as
    # a confirmation attempt (section 5.3 step 2) - full auto ends here.
    conn.execute(
        "UPDATE conversations SET ai_status = 'paused' WHERE tenant_id = %s AND id = %s",
        (tenant_id, conversation_id),
    )
    conn.execute(
        "UPDATE bookings SET state = 'confirmation_pending_approval', "
        "state_history = state_history || %s::jsonb WHERE tenant_id = %s AND id = %s",
        (
            Jsonb([{"state": "confirmation_pending_approval", "at": _now_iso(), "actor": "system"}]),
            tenant_id,
            pending.booking_id,
        ),
    )

    draft_text = generate_initial_approval_draft(draft_client, system_blocks, active_language)
    draft_id = conn.execute(
        "INSERT INTO drafts (id, tenant_id, conversation_id, booking_id, purpose, versions, status) "
        "VALUES (gen_random_uuid(), %s, %s, %s, 'confirm_approve', %s, 'pending_approval') RETURNING id",
        (
            tenant_id,
            conversation_id,
            pending.booking_id,
            Jsonb([{"text": draft_text, "source": "generated", "at": _now_iso()}]),
        ),
    ).fetchone()[0]

    return ConfirmationTriggerResult(triggered=True, draft_id=str(draft_id), draft_text=draft_text)


def _no_tools_executor(name: str, args: dict[str, Any]) -> ToolResult:
    raise NotImplementedError(f"classification/draft calls carry no tools; unexpected call to {name}")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
