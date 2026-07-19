"""Shared notif-queue publish type (SPEC.md sections 10 and 13). Every
route that changes something a live viewer or a push notification
might care about takes this as a dependency, the same shape
agent_runner and booking_sweeper already publish with - notifier is
the single fan-out point for both push and live WebSocket updates.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

NotifSender = Callable[[str, str, dict[str, Any]], None]  # (tenant_id, event, payload) -> None
