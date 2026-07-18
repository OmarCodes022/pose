"""Lambda entrypoint for the api service (SPEC.md §11.2, §10).

REST for CRUD (services, horaires, flow, settings, calendar) and
WebSocket for live inbox/thread updates, behind API Gateway. Real
routes are Phase 3 per the roadmap (§15) — this stub only proves the
API Gateway trigger and shared-package wiring are in place.
"""
import logging
from typing import Any

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    route = event.get("routeKey") or event.get("resource") or "unknown"
    logger.info("api received request for route %s", route)
    return {"statusCode": 200, "body": "{}"}
