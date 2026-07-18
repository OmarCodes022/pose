"""Lambda entrypoint for booking-sweeper (SPEC.md section 11.2, section 5.2).

Triggered by EventBridge rate(1 minute). No LLM call ever - the
execution role holds no Bedrock permission at all (section 11.5), and
this handler must never be changed to need one.
"""
import json
import logging
import os
from typing import Any

import boto3
from shared.db import get_connection

from .sweep import NotifEvent, sweep_all_tenants

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    with get_connection() as conn:
        events = sweep_all_tenants(conn)
    _publish_notif_events(events)
    logger.info("booking_sweeper tick transitioned=%d", len(events))
    return {"statusCode": 200, "transitioned": len(events)}


def _publish_notif_events(events: list[NotifEvent]) -> None:
    if not events:
        return
    sqs = boto3.client("sqs")
    queue_url = os.environ["NOTIF_QUEUE_URL"]
    for evt in events:
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps({"tenant_id": evt.tenant_id, "event": evt.event, "payload": evt.payload}),
        )
