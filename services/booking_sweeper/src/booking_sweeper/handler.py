"""Lambda entrypoint for booking-sweeper (SPEC.md §11.2, §5.2).

Triggered by EventBridge rate(1 minute). Pure logic, no LLM call ever
(§11.5: the execution role holds no Bedrock permission at all, and
this handler must never be changed to need one). Real state-transition
logic (tentative -> awaiting_customer_confirmation -> expired, approval
timeouts) is Phase 2 per the roadmap (§15) — this stub only proves the
scheduled trigger and shared-package wiring are in place.
"""
import logging
from typing import Any

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    logger.info("booking_sweeper tick")
    return {"statusCode": 200, "transitioned": 0}
