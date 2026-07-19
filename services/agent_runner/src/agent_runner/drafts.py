"""Draft/approval engine (SPEC.md section 6). Used by the confirmation
flow (section 5.3) and, per section 6, designed as the generic
mechanism for any future "human must approve" case.

approve/reject/propose_new_time each generate their own new draft
(section 5.3 step 5 - "each generating its own draft"), discarding
whatever draft preceded it. regenerate produces a new version on an
*existing* pending draft (section 6.2) - it never creates a new row,
since it is a correction loop, not a new decision. mark_sent is the
shared finalization every path funnels through: the only place a
draft moves to status='sent', and the one place a booking transition
happens as a result of a provider decision.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Literal

import psycopg
from psycopg.types.json import Jsonb
from shared.audit import write_audit_log

from .bedrock_client import ConverseClient

PathChosen = Literal["approve", "reject", "propose"]

_AUDIT_ACTION_FOR_PATH = {"approve": "booking_approved", "reject": "booking_rejected", "propose": "booking_rescheduled"}

_BOOKING_STATE_FOR_PATH = {"approve": "confirmed", "reject": "cancelled", "propose": "rescheduled_pending"}


@dataclass
class DraftResult:
    draft_id: str
    text: str


def approve(
    conn: psycopg.Connection,
    draft_client: ConverseClient,
    tenant_id: str,
    conversation_id: str,
    booking_id: str,
    system_blocks: list[dict[str, Any]],
    active_language: str,
    previous_draft_id: str | None = None,
) -> DraftResult:
    text = _generate(
        draft_client,
        system_blocks,
        f"The provider approved this booking. Write a warm confirmation reply to the customer in "
        f"{active_language}, confirming their appointment.",
    )
    return _create_draft(conn, tenant_id, conversation_id, booking_id, "confirm_approve", "approve", text, previous_draft_id)


def reject(
    conn: psycopg.Connection,
    draft_client: ConverseClient,
    tenant_id: str,
    conversation_id: str,
    booking_id: str,
    system_blocks: list[dict[str, Any]],
    active_language: str,
    previous_draft_id: str | None = None,
) -> DraftResult:
    text = _generate(
        draft_client,
        system_blocks,
        f"The provider declined this booking. Write a polite cancellation reply to the customer in {active_language}.",
    )
    return _create_draft(conn, tenant_id, conversation_id, booking_id, "confirm_reject", "reject", text, previous_draft_id)


def propose_new_time(
    conn: psycopg.Connection,
    draft_client: ConverseClient,
    tenant_id: str,
    conversation_id: str,
    booking_id: str,
    new_starts_at: str,
    system_blocks: list[dict[str, Any]],
    active_language: str,
    previous_draft_id: str | None = None,
) -> DraftResult:
    text = _generate(
        draft_client,
        system_blocks,
        f"The provider cannot make the original time and proposes {new_starts_at} instead. Write a reply to "
        f"the customer in {active_language} proposing this new time and asking them to confirm it.",
    )
    return _create_draft(
        conn,
        tenant_id,
        conversation_id,
        booking_id,
        "propose_time",
        "propose",
        text,
        previous_draft_id,
        extra_version_fields={"proposed_starts_at": new_starts_at},
    )


def regenerate(
    conn: psycopg.Connection,
    draft_client: ConverseClient,
    tenant_id: str,
    draft_id: str,
    instruction: str,
    system_blocks: list[dict[str, Any]],
    active_language: str,
) -> DraftResult:
    """SPEC.md section 6.2: the instruction can be written in any of the
    provider whitelisted languages without flipping the output language -
    achieved here simply by never touching active_language at all, the
    same as every other draft-generation path in this module."""
    draft_row = conn.execute(
        "SELECT versions FROM drafts WHERE tenant_id = %s AND id = %s", (tenant_id, draft_id)
    ).fetchone()
    versions = draft_row[0] or []
    previous_text = versions[-1]["text"] if versions else ""

    text = _generate(
        draft_client,
        system_blocks,
        f"Previous draft reply: {previous_text}\n\n"
        f"Provider instruction (write the reply in {active_language} regardless of what language this "
        f"instruction is written in): {instruction}",
    )

    new_version = {"text": text, "source": "regenerated", "instruction": instruction, "at": _now_iso()}
    conn.execute(
        "UPDATE drafts SET versions = versions || %s::jsonb WHERE tenant_id = %s AND id = %s",
        (Jsonb([new_version]), tenant_id, draft_id),
    )
    return DraftResult(draft_id=draft_id, text=text)


def mark_sent(conn: psycopg.Connection, tenant_id: str, draft_id: str, final_text: str) -> None:
    """The shared finalization step every path (Send as-is / Edit /
    Regenerate, section 6.1) funnels through. If `final_text` differs
    from the last stored version, that is a manual edit made right
    before sending, recorded as its own version."""
    draft_row = conn.execute(
        "SELECT booking_id, versions, path_chosen FROM drafts WHERE tenant_id = %s AND id = %s",
        (tenant_id, draft_id),
    ).fetchone()
    booking_id, versions, path_chosen = draft_row
    versions = list(versions or [])
    if not versions or versions[-1]["text"] != final_text:
        versions.append({"text": final_text, "source": "edited", "at": _now_iso()})

    conn.execute(
        "UPDATE drafts SET versions = %s, final_text = %s, status = 'sent', resolved_at = now() "
        "WHERE tenant_id = %s AND id = %s",
        (Jsonb(versions), final_text, tenant_id, draft_id),
    )
    write_audit_log(conn, tenant_id, "provider", "draft_sent", "draft", draft_id, after={"final_text": final_text})

    if booking_id is None or path_chosen is None:
        return  # e.g. a language_gate draft: nothing to transition

    new_state = _BOOKING_STATE_FOR_PATH[path_chosen]
    entry = [{"state": new_state, "at": _now_iso(), "actor": "provider"}]
    conn.execute(
        "UPDATE bookings SET state = %s, state_history = state_history || %s::jsonb WHERE tenant_id = %s AND id = %s",
        (new_state, Jsonb(entry), tenant_id, booking_id),
    )
    write_audit_log(
        conn, tenant_id, "provider", _AUDIT_ACTION_FOR_PATH[path_chosen], "booking", str(booking_id), after={"state": new_state}
    )


def _create_draft(
    conn: psycopg.Connection,
    tenant_id: str,
    conversation_id: str,
    booking_id: str,
    purpose: str,
    path_chosen: PathChosen,
    text: str,
    previous_draft_id: str | None,
    extra_version_fields: dict[str, Any] | None = None,
) -> DraftResult:
    if previous_draft_id is not None:
        conn.execute(
            "UPDATE drafts SET status = 'discarded' WHERE tenant_id = %s AND id = %s AND status = 'pending_approval'",
            (tenant_id, previous_draft_id),
        )
    version = {"text": text, "source": "generated", "at": _now_iso()}
    if extra_version_fields:
        version.update(extra_version_fields)
    draft_id = conn.execute(
        "INSERT INTO drafts (id, tenant_id, conversation_id, booking_id, purpose, path_chosen, versions, status) "
        "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, 'pending_approval') RETURNING id",
        (tenant_id, conversation_id, booking_id, purpose, path_chosen, Jsonb([version])),
    ).fetchone()[0]
    return DraftResult(draft_id=str(draft_id), text=text)


def _generate(draft_client: ConverseClient, system_blocks: list[dict[str, Any]], instruction: str) -> str:
    messages = [{"role": "user", "content": [{"text": instruction}]}]
    result = draft_client.call_with_tools(system_blocks, messages, tool_executor=_no_tools_executor)
    return result.text


def _no_tools_executor(name: str, args: dict[str, Any]) -> Any:
    raise NotImplementedError(f"draft generation calls carry no tools; unexpected call to {name}")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()
