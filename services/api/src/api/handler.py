"""Lambda entrypoint for the api service (SPEC.md section 11.2, section
10). REST for CRUD (services, horaires, flow, settings, calendar) and
WebSocket for live inbox/thread updates, behind API Gateway.

Real routing exists so far only for the five draft-action endpoints
(SPEC.md section 6) - the rest of the CRUD surface is app-driven work,
built alongside the screens that need it (section 15 Phase 3).
route_request() is the testable core; handler() only builds the real
DB connection and SQS sender.
"""
import json
import logging
import os
from typing import Any

import boto3
import psycopg
from shared.db import get_connection

from .draft_routes import QueueSender, handle_draft_action_request

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    with get_connection() as conn:
        return route_request(conn, _sqs_queue_sender(), event)


def route_request(conn: psycopg.Connection, sender: QueueSender, event: dict[str, Any]) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    if "/drafts/" in path:
        return handle_draft_action_request(conn, sender, event)
    logger.info("api received request for unmatched route %s", path)
    return {"statusCode": 404, "body": json.dumps({"error": "not found"})}


def _sqs_queue_sender() -> QueueSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["DRAFT_ACTIONS_QUEUE_URL"]

    def send(message: dict[str, Any]) -> None:
        sqs.send_message(QueueUrl=queue_url, MessageBody=json.dumps(message))

    return send
