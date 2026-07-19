"""Lambda entrypoint for notifier (SPEC.md section 11.2, section 10,
section 13).

Consumes notif-queue, fans out to two independent channels: push via
Expo (FCM/APNs handled transparently by Expo's own push service, gated
to the fixed section-13 event list) and a live WebSocket broadcast to
any open connections for that tenant (section 10, no allow-list -
every event broadcasts). handler() is the real Lambda entrypoint;
push.deliver()/ws_broadcast.broadcast() are the testable core.
"""
import json
import logging
import os
import urllib.request
from typing import Any

import boto3
from shared.db import get_connection, tenant_scope

from .push import EXPO_PUSH_URL, NotifMessage, PushSender, deliver
from .ws_broadcast import StaleConnectionError, WsBroadcaster, broadcast

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    push_sender = _http_push_sender()
    ws_sender = _apigw_ws_sender()
    pushed = 0
    broadcasted = 0
    with get_connection() as conn:
        for record in event.get("Records", []):
            body = json.loads(record["body"])
            message = NotifMessage(tenant_id=body["tenant_id"], event=body["event"], payload=body.get("payload", {}))
            with tenant_scope(conn, message.tenant_id):
                pushed += deliver(conn, push_sender, message)
                broadcasted += broadcast(conn, ws_sender, message)
    logger.info("notifier pushed=%d broadcasted=%d", pushed, broadcasted)
    return {"statusCode": 200, "pushed": pushed, "broadcasted": broadcasted}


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


def _apigw_ws_sender() -> WsBroadcaster:
    client = boto3.client("apigatewaymanagementapi", endpoint_url=os.environ["WEBSOCKET_ENDPOINT"])

    def send(connection_id: str, message: NotifMessage) -> None:
        try:
            client.post_to_connection(
                ConnectionId=connection_id,
                Data=json.dumps({"event": message.event, "payload": message.payload}).encode("utf-8"),
            )
        except client.exceptions.GoneException as exc:
            raise StaleConnectionError from exc

    return send
