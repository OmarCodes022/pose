"""Lambda entrypoint for the api service (SPEC.md section 11.2, section
10). REST for CRUD (services, horaires, flow, settings, calendar) and
WebSocket for live inbox/thread updates, behind API Gateway.

Real routing exists so far for the five draft-action endpoints
(SPEC.md section 6), the conversations list (section 10.1 Inbox),
conversation detail, takeover/resume/manual-message (section 10.2),
the customer sheet (section 10.3), and bookings/calendar (section
10.4) - the rest of the CRUD surface is app-driven work, built
alongside the screens that need it (section 15 Phase 3).
route_request() is the testable core; handler() only builds the real
DB connection and SQS senders.
"""
import json
import logging
import os
import uuid
from typing import Any

import boto3
import psycopg
from botocore.exceptions import ClientError
from shared.db import get_connection

from .availability_routes import (
    handle_create_exception_request,
    handle_create_rule_request,
    handle_delete_exception_request,
    handle_delete_rule_request,
    handle_get_availability_request,
    handle_update_exception_request,
    handle_update_rule_request,
)
from .booking_routes import (
    handle_create_booking_request,
    handle_get_booking_request,
    handle_list_bookings_request,
    handle_update_booking_request,
)
from .conversation_actions import (
    OutboundSender,
    handle_mark_read_request,
    handle_resume_request,
    handle_send_manual_message_request,
    handle_takeover_request,
    handle_update_conversation_request,
)
from .conversation_routes import PresignGet, handle_get_conversation_request, handle_list_conversations_request
from .customer_routes import (
    handle_get_customer_request,
    handle_search_customers_request,
    handle_update_customer_request,
)
from .draft_routes import QueueSender, handle_draft_action_request
from .export_routes import handle_data_deletion_request, handle_export_request
from .flow_routes import (
    handle_create_flow_step_request,
    handle_delete_flow_step_request,
    handle_list_flow_steps_request,
    handle_update_flow_step_request,
)
from .media_routes import PresignPut, handle_create_media_upload_url_request
from .message_action_routes import handle_forward_message_request, handle_react_message_request
from .message_edit_routes import handle_delete_message_request, handle_edit_message_request
from .notify import NotifSender
from .onboarding_routes import handle_create_tenant_request
from .service_routes import (
    handle_create_service_request,
    handle_delete_service_request,
    handle_list_services_request,
    handle_update_service_request,
)
from .tenant_routes import handle_get_tenant_request, handle_update_tenant_request
from .wa_session_routes import (
    WorkerLauncher,
    WorkerStopper,
    handle_create_wa_session_link_request,
    handle_delete_wa_session_request,
    handle_get_wa_session_request,
)
from .websocket_routes import route_websocket_event

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    with get_connection() as conn:
        # WebSocket proxy events (SPEC.md section 10) carry a connectionId
        # and no REST path/httpMethod at all - routed separately from
        # route_request() rather than threading WS-only concerns through it.
        if "connectionId" in event.get("requestContext", {}):
            return route_websocket_event(conn, _cognito_client(), event)
        return route_request(
            conn,
            _sqs_queue_sender(),
            _outbound_queue_sender(),
            _sqs_notif_sender(),
            event,
            _presign_get(),
            _presign_put(),
            _worker_launcher(),
            _worker_stopper(),
        )


def route_request(
    conn: psycopg.Connection,
    sender: QueueSender,
    outbound_sender: OutboundSender,
    notif_sender: NotifSender,
    event: dict[str, Any],
    presign_get: PresignGet | None = None,
    presign_put: PresignPut | None = None,
    launch_worker: WorkerLauncher | None = None,
    stop_worker: WorkerStopper | None = None,
) -> dict[str, Any]:
    path = event.get("path") or event.get("rawPath") or ""
    method = event.get("httpMethod")

    if "/drafts/" in path:
        return handle_draft_action_request(conn, sender, event)
    if path == "/conversations" and method == "GET":
        return handle_list_conversations_request(conn, event)
    if method == "POST" and path.endswith("/takeover"):
        return handle_takeover_request(conn, notif_sender, event)
    if method == "POST" and path.endswith("/resume"):
        return handle_resume_request(conn, notif_sender, event)
    if method == "POST" and path.endswith("/read"):
        return handle_mark_read_request(conn, outbound_sender, event)
    if method == "POST" and path.endswith("/media-upload-url"):
        if presign_put is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        return handle_create_media_upload_url_request(conn, presign_put, event)
    if method == "POST" and path.endswith("/react"):
        return handle_react_message_request(conn, outbound_sender, notif_sender, event)
    if method == "POST" and path.endswith("/forward"):
        return handle_forward_message_request(conn, outbound_sender, notif_sender, event)
    if method == "POST" and path.endswith("/messages"):
        return handle_send_manual_message_request(conn, outbound_sender, notif_sender, event)
    if method == "PATCH" and "/messages/" in path:
        return handle_edit_message_request(conn, outbound_sender, notif_sender, event)
    if method == "DELETE" and "/messages/" in path:
        return handle_delete_message_request(conn, outbound_sender, notif_sender, event)
    # After the message PATCH above, so /conversations/{id}/messages/{mid}
    # never lands here; the handler re-matches the bare /conversations/{id}.
    if method == "PATCH" and path.startswith("/conversations/"):
        return handle_update_conversation_request(conn, event)
    if method == "GET" and path.startswith("/conversations/"):
        return handle_get_conversation_request(conn, event, presign_get)
    if path == "/customers" and method == "GET":
        return handle_search_customers_request(conn, event)
    if method == "GET" and path.startswith("/customers/"):
        return handle_get_customer_request(conn, event)
    if method == "PATCH" and path.startswith("/customers/"):
        return handle_update_customer_request(conn, event)
    if path == "/services" and method == "GET":
        return handle_list_services_request(conn, event)
    if path == "/services" and method == "POST":
        return handle_create_service_request(conn, event)
    if method == "PATCH" and path.startswith("/services/"):
        return handle_update_service_request(conn, event)
    if method == "DELETE" and path.startswith("/services/"):
        return handle_delete_service_request(conn, event)
    if path == "/bookings" and method == "GET":
        return handle_list_bookings_request(conn, event)
    if path == "/bookings" and method == "POST":
        return handle_create_booking_request(conn, notif_sender, event)
    if method == "GET" and path.startswith("/bookings/"):
        return handle_get_booking_request(conn, event)
    if method == "PATCH" and path.startswith("/bookings/"):
        return handle_update_booking_request(conn, notif_sender, event)
    if path == "/availability" and method == "GET":
        return handle_get_availability_request(conn, event)
    if path == "/availability/rules" and method == "POST":
        return handle_create_rule_request(conn, event)
    if method == "PATCH" and path.startswith("/availability/rules/"):
        return handle_update_rule_request(conn, event)
    if method == "DELETE" and path.startswith("/availability/rules/"):
        return handle_delete_rule_request(conn, event)
    if path == "/availability/exceptions" and method == "POST":
        return handle_create_exception_request(conn, event)
    if method == "PATCH" and path.startswith("/availability/exceptions/"):
        return handle_update_exception_request(conn, event)
    if method == "DELETE" and path.startswith("/availability/exceptions/"):
        return handle_delete_exception_request(conn, event)
    if path == "/tenant" and method == "GET":
        return handle_get_tenant_request(conn, event)
    if path == "/tenant" and method == "PATCH":
        return handle_update_tenant_request(conn, event)
    if path == "/flow-steps" and method == "GET":
        return handle_list_flow_steps_request(conn, event)
    if path == "/flow-steps" and method == "POST":
        return handle_create_flow_step_request(conn, event)
    if method == "PATCH" and path.startswith("/flow-steps/"):
        return handle_update_flow_step_request(conn, event)
    if method == "DELETE" and path.startswith("/flow-steps/"):
        return handle_delete_flow_step_request(conn, event)
    if path == "/export" and method == "GET":
        return handle_export_request(conn, event)
    if path == "/data-deletion" and method == "POST":
        return handle_data_deletion_request(conn, event)
    if path == "/wa-session" and method == "GET":
        return handle_get_wa_session_request(conn, event)
    if path == "/wa-session/link" and method == "POST":
        if launch_worker is None or stop_worker is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        return handle_create_wa_session_link_request(conn, launch_worker, stop_worker, event)
    if path == "/wa-session" and method == "DELETE":
        if stop_worker is None:
            return {"statusCode": 404, "body": json.dumps({"error": "not found"})}
        return handle_delete_wa_session_request(conn, stop_worker, event)
    if path == "/tenants" and method == "POST":
        return handle_create_tenant_request(conn, event)

    logger.info("api received request for unmatched route %s %s", method, path)
    return {"statusCode": 404, "body": json.dumps({"error": "not found"})}


def _sqs_queue_sender() -> QueueSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["DRAFT_ACTIONS_QUEUE_URL"]

    def send(message: dict[str, Any]) -> None:
        sqs.send_message(QueueUrl=queue_url, MessageBody=json.dumps(message))

    return send


def _outbound_queue_sender() -> OutboundSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["OUTBOUND_QUEUE_URL"]

    def send(envelope: dict[str, Any]) -> None:
        # FIFO queue: MessageGroupId keeps per-conversation ordering. Dedup is
        # per-send (fresh uuid) because each envelope is a distinct intentional
        # action. Keying dedup on message_id previously collapsed a reaction and
        # its removal (same message, <5min apart) into one and silently dropped
        # the removal; read envelopes also carry no message_id at all (KeyError).
        sqs.send_message(
            QueueUrl=queue_url,
            MessageBody=json.dumps(envelope),
            MessageGroupId=envelope["conversation_id"],
            MessageDeduplicationId=str(uuid.uuid4()),
        )

    return send


def _presign_get() -> PresignGet:
    s3 = boto3.client("s3")
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    def presign(key: str) -> str:
        return s3.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": key}, ExpiresIn=900)

    return presign


def _presign_put() -> PresignPut:
    s3 = boto3.client("s3")
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    def presign(key: str, content_type: str) -> str:
        return s3.generate_presigned_url(
            "put_object", Params={"Bucket": bucket, "Key": key, "ContentType": content_type}, ExpiresIn=900
        )

    return presign


def _sqs_notif_sender() -> NotifSender:
    sqs = boto3.client("sqs")
    queue_url = os.environ["NOTIF_QUEUE_URL"]

    def send(tenant_id: str, event: str, payload: dict[str, Any]) -> None:
        sqs.send_message(QueueUrl=queue_url, MessageBody=json.dumps({"tenant_id": tenant_id, "event": event, "payload": payload}))

    return send


def _cognito_client() -> Any:
    return boto3.client("cognito-idp")


def _worker_launcher() -> WorkerLauncher:
    ecs = boto3.client("ecs")
    cluster_arn = os.environ["WORKER_CLUSTER_ARN"]
    task_definition_arn = os.environ["WORKER_TASK_DEFINITION_ARN"]
    container_name = os.environ["WORKER_CONTAINER_NAME"]
    subnet_ids = os.environ["WORKER_SUBNET_IDS"].split(",")
    security_group_ids = os.environ["WORKER_SECURITY_GROUP_IDS"].split(",")

    def launch(tenant_id: str, phone_number: str | None) -> str:
        environment = [{"name": "TENANT_ID", "value": tenant_id}]
        # Present only for the "link with phone number" flow - its
        # absence is what tells the worker to fall back to QR linking
        # (index.ts checks PAIRING_PHONE_NUMBER, not a boolean flag).
        if phone_number:
            environment.append({"name": "PAIRING_PHONE_NUMBER", "value": phone_number})
        response = ecs.run_task(
            cluster=cluster_arn,
            taskDefinition=task_definition_arn,
            launchType="FARGATE",
            networkConfiguration={
                "awsvpcConfiguration": {
                    "subnets": subnet_ids,
                    "securityGroups": security_group_ids,
                    "assignPublicIp": "DISABLED",
                }
            },
            overrides={"containerOverrides": [{"name": container_name, "environment": environment}]},
        )
        return response["tasks"][0]["taskArn"]

    return launch


def _worker_stopper() -> WorkerStopper:
    ecs = boto3.client("ecs")
    cluster_arn = os.environ["WORKER_CLUSTER_ARN"]
    # The worker family (task-definition name without the revision):
    # list_tasks filters on it so the sweep only ever sees worker tasks.
    family = os.environ["WORKER_TASK_DEFINITION_ARN"].split("/")[-1].split(":")[0]

    def tenant_task_arns(tenant_id: str) -> list[str]:
        # Every live (RUNNING desired-status covers PROVISIONING/PENDING
        # too) worker task launched for this tenant, identified by the
        # TENANT_ID container-override every launcher sets. This is how
        # ghosts die: a task the row never recorded (manual relaunch) or
        # whose recorded ARN was overwritten kept running - and fighting
        # the tenant's WhatsApp session - forever, because stopping only
        # the recorded ARN could never reach it.
        task_arns: list[str] = []
        token: str | None = None
        while True:
            kwargs = {"cluster": cluster_arn, "family": family, "desiredStatus": "RUNNING"}
            if token:
                kwargs["nextToken"] = token
            page = ecs.list_tasks(**kwargs)
            task_arns.extend(page.get("taskArns", []))
            token = page.get("nextToken")
            if not token:
                break
        matched = []
        for start in range(0, len(task_arns), 100):  # describe_tasks caps at 100
            described = ecs.describe_tasks(cluster=cluster_arn, tasks=task_arns[start : start + 100])
            for task in described.get("tasks", []):
                for override in task.get("overrides", {}).get("containerOverrides", []):
                    env = {e.get("name"): e.get("value") for e in override.get("environment", [])}
                    if env.get("TENANT_ID") == tenant_id:
                        matched.append(task["taskArn"])
        return matched

    def stop(tenant_id: str, recorded_task_arn: str | None) -> None:
        # The recorded task first (works even when the sweep below cannot
        # see it), then every discovered stray. Each stop is best-effort:
        # a task that already stopped still leaves StopTask a success, an
        # expired/foreign ARN raises and is only logged, and a sweep
        # failure must never block the recorded stop or the caller.
        targets = dict.fromkeys([recorded_task_arn] if recorded_task_arn else [])
        try:
            targets.update(dict.fromkeys(tenant_task_arns(tenant_id)))
        except ClientError as exc:
            logger.warning("worker sweep failed for tenant %s: %s", tenant_id, exc)
        for task_arn in targets:
            try:
                ecs.stop_task(cluster=cluster_arn, task=task_arn, reason="superseded by a new wa-session link")
            except ClientError as exc:
                logger.warning("failed to stop superseded worker %s: %s", task_arn, exc)

    return stop
