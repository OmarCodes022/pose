"""Expo push delivery (SPEC.md section 13, section 10.5's push
via Expo). The HTTP call is injected (PushSender) so this is testable
with a fake - no real network call in tests, and no new HTTP client
dependency: the real sender in handler.py uses stdlib urllib for one
POST.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

import psycopg

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

# One line per event in the notifications table, SPEC.md section 13.
_EVENT_COPY: dict[str, tuple[str, str]] = {
    "confirmation_approval_ready": ("Confirmation to review", "A customer confirmed their appointment. Review and approve."),
    "approval_timeout_reminder": ("Still waiting on you", "An approval is still pending your review."),
    "approval_auto_approved": ("Booking auto-confirmed", "An approval timed out and was auto-confirmed."),
    "booking_expired": ("Booking expired", "A customer did not confirm in time. The slot has been freed."),
    "new_tentative_booking": ("New booking", "The assistant created a new tentative booking."),
    "language_gate_failure": ("Message needs review", "A reply could not be sent automatically. Review it."),
    "session_disconnected": ("WhatsApp disconnected", "Reconnect your WhatsApp session to keep replying."),
}


class PushSender(Protocol):
    def __call__(self, messages: list[dict[str, Any]]) -> None: ...


@dataclass
class NotifMessage:
    tenant_id: str
    event: str
    payload: dict[str, Any]


def fetch_push_tokens(conn: psycopg.Connection, tenant_id: str) -> list[str]:
    rows = conn.execute("SELECT expo_push_token FROM push_tokens WHERE tenant_id = %s", (tenant_id,)).fetchall()
    return [row[0] for row in rows]


def build_push_messages(tokens: list[str], event: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
    title, body = _EVENT_COPY.get(event, (event, "You have a new notification."))
    return [{"to": token, "title": title, "body": body, "data": payload} for token in tokens]


def deliver(conn: psycopg.Connection, sender: PushSender, message: NotifMessage) -> int:
    # Only the fixed set of events in SPEC.md section 13 are push-worthy -
    # everything else (e.g. message_created, fired on every single inbound
    # WhatsApp message for live inbox updates) would otherwise spam a
    # push with the generic fallback copy for an event never meant to page
    # the provider's phone.
    if message.event not in _EVENT_COPY:
        return 0
    tokens = fetch_push_tokens(conn, message.tenant_id)
    if not tokens:
        return 0
    push_messages = build_push_messages(tokens, message.event, message.payload)
    sender(push_messages)
    return len(push_messages)
