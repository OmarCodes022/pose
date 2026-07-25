"""Regression test for a production bug: the AI's replies were built
directly by _sqs_outbound_sender's own send() (handler.py), which never
set "kind" in the SQS message body it publishes. The Baileys worker's
SendOutboundEnvelope requires "kind" (transport/baileys-worker/src/
queue.ts) and BaileysTransport.sendMessage throws "unsupported outbound
message kind for this pass: undefined" without it - confirmed against
/ecs/rdv-baileys-worker-dev for tenant 1c33c587-98f2-4c91-83de-53957084099f,
where every 'agent' message row had an empty wa_message_id while every
'customer' row had one. No database needed for this test - it only
checks the JSON body handed to boto3's SQS client.
"""
import json
from unittest.mock import MagicMock, patch

from agent_runner.handler import _sqs_outbound_sender


def test_sqs_outbound_sender_includes_kind_text():
    fake_sqs = MagicMock()
    with patch("agent_runner.handler.boto3.client", return_value=fake_sqs), patch.dict(
        "os.environ", {"OUTBOUND_QUEUE_URL": "https://example/queue"}
    ):
        send = _sqs_outbound_sender()
        send("tenant-1", "conv-1", "msg-1", "Bonjour !")

    body = json.loads(fake_sqs.send_message.call_args.kwargs["MessageBody"])
    assert body == {
        "action": "send",
        "tenant_id": "tenant-1",
        "conversation_id": "conv-1",
        "message_id": "msg-1",
        "kind": "text",
        "text": "Bonjour !",
    }
    assert fake_sqs.send_message.call_args.kwargs["MessageGroupId"] == "conv-1"
    assert fake_sqs.send_message.call_args.kwargs["MessageDeduplicationId"] == "msg-1"
