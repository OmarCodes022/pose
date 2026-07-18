"""Lambda entrypoint for notifier (SPEC.md §11.2, §13).

Consumes notif-queue, fans out to push (FCM/APNs via Expo). Real push
delivery and badge-count logic is Phase 3 per the roadmap (§15) — this
stub only proves the SQS trigger and shared-package wiring are in place.
"""
import json
import logging
from typing import Any

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    for record in event.get("Records", []):
        body = json.loads(record["body"])
        logger.info("notifier would push event %s to tenant %s", body.get("event"), body.get("tenant_id"))
    return {"statusCode": 200}
