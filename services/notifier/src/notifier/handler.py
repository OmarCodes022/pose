"""Lambda entrypoint for notifier (SPEC.md section 11.2, section 13).

Consumes notif-queue, fans out to push via Expo (FCM/APNs handled
transparently by Expo's own push service). handler() is the real
Lambda entrypoint; push.deliver() is the testable core.
"""
import json
import logging
import urllib.request
from typing import Any

from shared.db import get_connection, tenant_scope

from .push import EXPO_PUSH_URL, NotifMessage, PushSender, deliver

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    sender = _http_push_sender()
    delivered = 0
    with get_connection() as conn:
        for record in event.get("Records", []):
            body = json.loads(record["body"])
            message = NotifMessage(tenant_id=body["tenant_id"], event=body["event"], payload=body.get("payload", {}))
            with tenant_scope(conn, message.tenant_id):
                delivered += deliver(conn, sender, message)
    logger.info("notifier delivered=%d", delivered)
    return {"statusCode": 200, "delivered": delivered}


def _http_push_sender() -> PushSender:
    def send(messages: list[dict[str, Any]]) -> None:
        request = urllib.request.Request(  # noqa: S310 - fixed https URL, not user-controlled
            EXPO_PUSH_URL,
            data=json.dumps(messages).encode("utf-8"),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=10) as response:  # noqa: S310
            if response.status >= 400:
                raise RuntimeError(f"expo push failed with status {response.status}")

    return send
