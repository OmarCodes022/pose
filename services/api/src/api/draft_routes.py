"""Draft-action routing (SPEC.md section 6, section 10.2 approval
cards). Real routing for exactly the five draft-action endpoints; the
rest of the eventual CRUD surface (services, availability, flow
editor, customer sheet, calendar, settings) is app-driven work, built
alongside the screens that need it.

Every request resolves its tenant_id from the authenticated Cognito
user (never trusts anything in the request body for it), matching the
same "never trust the caller for scope" posture as the tool executor
in agent-runner (section 8.1.2).
"""
from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import psycopg

from .auth import RequestError, authenticated_tenant_id

QueueSender = Callable[[dict[str, Any]], None]

_ROUTE_PATTERN = re.compile(
    r"^/conversations/(?P<conversation_id>[^/]+)/drafts/(?P<draft_id>[^/]+)"
    r"/(?P<action>approve|reject|propose|regenerate|send)$"
)

# For approve/reject/propose, the draft in the URL is the one being
# replaced (it becomes previous_draft_id, see drafts.py in agent-runner);
# for regenerate/send it is the draft actually being acted on.
_REPLACES_PREVIOUS_DRAFT = {"approve", "reject", "propose"}

_REQUIRED_BODY_FIELDS = {
    "approve": ["booking_id"],
    "reject": ["booking_id"],
    "propose": ["booking_id", "new_starts_at"],
    "regenerate": ["instruction"],
    "send": ["final_text"],
}


@dataclass
class AuthenticatedRequest:
    tenant_id: str
    conversation_id: str
    draft_id: str
    body: dict[str, Any]


def parse_draft_action_request(conn: psycopg.Connection, event: dict[str, Any]) -> tuple[str, AuthenticatedRequest]:
    path = event.get("path") or event.get("rawPath") or ""
    match = _ROUTE_PATTERN.match(path)
    if match is None:
        raise RequestError(404, f"no such route: {path}")

    tenant_id = authenticated_tenant_id(conn, event)

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError as exc:
        raise RequestError(400, "invalid JSON body") from exc

    request = AuthenticatedRequest(
        tenant_id=tenant_id,
        conversation_id=match.group("conversation_id"),
        draft_id=match.group("draft_id"),
        body=body,
    )
    return match.group("action"), request


def build_draft_action_message(action: str, request: AuthenticatedRequest) -> dict[str, Any]:
    missing = [field for field in _REQUIRED_BODY_FIELDS[action] if field not in request.body]
    if missing:
        raise RequestError(400, f"missing required fields: {', '.join(missing)}")

    message: dict[str, Any] = {
        "action": action,
        "tenant_id": request.tenant_id,
        "conversation_id": request.conversation_id,
    }
    if action in _REPLACES_PREVIOUS_DRAFT:
        message["previous_draft_id"] = request.draft_id
    else:
        message["draft_id"] = request.draft_id

    for field in _REQUIRED_BODY_FIELDS[action]:
        message[field] = request.body[field]
    return message


def handle_draft_action_request(conn: psycopg.Connection, sender: QueueSender, event: dict[str, Any]) -> dict[str, Any]:
    try:
        action, request = parse_draft_action_request(conn, event)
        message = build_draft_action_message(action, request)
    except RequestError as exc:
        return {"statusCode": exc.status_code, "body": json.dumps({"error": exc.message})}

    sender(message)
    return {"statusCode": 202, "body": json.dumps({"status": "accepted", "action": action})}
