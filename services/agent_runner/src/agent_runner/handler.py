"""Lambda entrypoint for agent-runner (SPEC.md §11.2, §7).

Consumes inbound-queue. Real logic (raw Bedrock `converse` tool loop,
tool executor, language detection gate) is Phase 1 per the roadmap
(§15) — this stub only proves the SQS trigger and shared-package
wiring are in place.
"""
import json
import logging
from typing import Any

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    for record in event.get("Records", []):
        body = json.loads(record["body"])
        logger.info("agent_runner received message for conversation %s", body.get("conversation_id"))
    return {"statusCode": 200}
