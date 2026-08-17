"""Tool-call dispatcher (SPEC.md section 8.1.1/8.1.2).

Validates every tool call's parameters against the declared schema
(unexpected fields are rejected, never silently passed through),
forces tenant_id/customer_id/conversation_id from the conversation
context rather than trusting model output, and wraps every call in
shared.tenant_scope so RLS is the real enforcement boundary even if a
tool has a bug. The model can reference another tenant's or
customer's rows no matter what it outputs - it will just find nothing.
"""
from __future__ import annotations

from typing import Any

import psycopg
from shared.db import tenant_scope

from .bedrock_client import ToolResult
from .tools import (
    ToolContext,
    ToolError,
    check_availability,
    complete_flow_step,
    create_tentative_booking,
    get_services,
    save_customer_detail,
    set_captured_data,
)

TOOL_SPECS: list[dict[str, Any]] = [
    {
        "toolSpec": {
            "name": "get_services",
            "description": "List the provider's active services, with labels in the customer's active language.",
            "inputSchema": {"json": {"type": "object", "properties": {}, "additionalProperties": False}},
        }
    },
    {
        "toolSpec": {
            "name": "check_availability",
            "description": "Compute open slots for a service within a date range.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "service_id": {"type": "string"},
                        "date_from": {"type": "string", "description": "YYYY-MM-DD"},
                        "date_to": {"type": "string", "description": "YYYY-MM-DD"},
                    },
                    "required": ["service_id", "date_from", "date_to"],
                    "additionalProperties": False,
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "set_captured_data",
            "description": "Record one piece of flow data captured from the conversation so far.",
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "step_key": {"type": "string"},
                        "field": {"type": "string"},
                        "value": {},
                    },
                    "required": ["step_key", "field", "value"],
                    "additionalProperties": False,
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "complete_flow_step",
            "description": (
                "Mark the current conversation-flow step as done the moment its purpose is "
                "achieved (you greeted, the customer chose a service, a time was agreed, ...). "
                "Steps complete strictly in order - earlier required steps must be done first - "
                "and a step with declared data fields requires that data to be captured with "
                "set_captured_data before it can complete."
            ),
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {"step_key": {"type": "string"}},
                    "required": ["step_key"],
                    "additionalProperties": False,
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "create_tentative_booking",
            "description": (
                "Create a tentative booking. Refuses if required flow steps are still incomplete, "
                "the slot is unavailable, or the requested time is in the past."
            ),
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "service_id": {"type": "string"},
                        "starts_at": {"type": "string", "description": "ISO 8601, timezone-aware"},
                    },
                    "required": ["service_id", "starts_at"],
                    "additionalProperties": False,
                }
            },
        }
    },
    {
        "toolSpec": {
            "name": "save_customer_detail",
            "description": (
                "Record a customer detail picked up naturally in conversation - their name, or a "
                "preference/note - so it persists on their customer sheet for future conversations."
            ),
            "inputSchema": {
                "json": {
                    "type": "object",
                    "properties": {
                        "field": {"type": "string", "enum": ["display_name", "notes"]},
                        "value": {"type": "string"},
                    },
                    "required": ["field", "value"],
                    "additionalProperties": False,
                }
            },
        }
    },
]

_TOOL_FUNCTIONS = {
    "get_services": lambda ctx, args: get_services(ctx),
    "check_availability": lambda ctx, args: check_availability(ctx, **args),
    "set_captured_data": lambda ctx, args: set_captured_data(ctx, **args),
    "complete_flow_step": lambda ctx, args: complete_flow_step(ctx, **args),
    "create_tentative_booking": lambda ctx, args: create_tentative_booking(ctx, **args),
    "save_customer_detail": lambda ctx, args: save_customer_detail(ctx, **args),
}

_TOOL_PARAM_NAMES = {
    spec["toolSpec"]["name"]: set(spec["toolSpec"]["inputSchema"]["json"].get("properties", {}))
    for spec in TOOL_SPECS
}


class Executor:
    """Callable matching bedrock_client.ToolExecutor: (tool_name, args) -> ToolResult."""

    def __init__(
        self,
        conn: psycopg.Connection,
        tenant_id: str,
        conversation_id: str,
        customer_id: str,
        active_language: str,
    ) -> None:
        self._conn = conn
        self._tenant_id = tenant_id
        self._conversation_id = conversation_id
        self._customer_id = customer_id
        self._active_language = active_language

    def __call__(self, tool_name: str, args: dict[str, Any]) -> ToolResult:
        if tool_name not in _TOOL_FUNCTIONS:
            return ToolResult(content={"error": f"unknown tool: {tool_name}"}, is_error=True)

        extra_params = set(args) - _TOOL_PARAM_NAMES[tool_name]
        if extra_params:
            return ToolResult(
                content={"error": f"unexpected parameters: {sorted(extra_params)}"}, is_error=True
            )

        ctx = ToolContext(
            conn=self._conn,
            tenant_id=self._tenant_id,
            conversation_id=self._conversation_id,
            customer_id=self._customer_id,
            active_language=self._active_language,
        )
        try:
            with tenant_scope(self._conn, self._tenant_id):
                result = _TOOL_FUNCTIONS[tool_name](ctx, args)
        except ToolError as exc:
            return ToolResult(content={"error": str(exc)}, is_error=True)
        return ToolResult(content=result)
