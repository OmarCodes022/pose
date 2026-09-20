"""Lambda entrypoint for worker-supervisor (SPEC.md section 15 Phase 4).

Triggered by an EventBridge rule on ECS Task State Change events for the
Baileys worker cluster (lastStatus STOPPED). Wires the boto3 clients and
delegates every decision to supervisor.process_stop_event. No LLM call,
ever - like booking_sweeper this function holds no Bedrock permission.

The ecs:RunTask shape is a deliberate copy of the API's _worker_launcher
(services/api/src/api/handler.py) so a supervisor relaunch is
indistinguishable from an API launch: same cluster, task definition,
awsvpc subnets/security groups, assignPublicIp DISABLED, and a single
TENANT_ID container override.
"""
import logging
import os
from typing import Any

import boto3
from shared.db import get_connection

from .supervisor import Relauncher, TaskStopper, process_stop_event, sweep_stale_sessions

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)


def _worker_relauncher(ecs: Any) -> Relauncher:
    cluster_arn = os.environ["WORKER_CLUSTER_ARN"]
    task_definition_arn = os.environ["WORKER_TASK_DEFINITION_ARN"]
    container_name = os.environ["WORKER_CONTAINER_NAME"]
    subnet_ids = os.environ["WORKER_SUBNET_IDS"].split(",")
    security_group_ids = os.environ["WORKER_SECURITY_GROUP_IDS"].split(",")

    def relaunch(tenant_id: str) -> str:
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
            # No PAIRING_PHONE_NUMBER: a registered session resumes from its
            # saved creds, so the relaunched worker reconnects silently
            # rather than starting a fresh QR/pairing handshake.
            overrides={
                "containerOverrides": [
                    {"name": container_name, "environment": [{"name": "TENANT_ID", "value": tenant_id}]}
                ]
            },
        )
        return response["tasks"][0]["taskArn"]

    return relaunch


def _task_stopper(ecs: Any) -> TaskStopper:
    cluster_arn = os.environ["WORKER_CLUSTER_ARN"]

    def stop(tenant_id: str, task_arn: str | None) -> None:
        if not task_arn:
            return
        ecs.stop_task(cluster=cluster_arn, task=task_arn, reason="wedged worker replaced by supervisor")

    return stop


def _is_scheduled_tick(event: dict[str, Any]) -> bool:
    """A scheduled EventBridge tick, as opposed to an ECS state change.

    Matched on the event envelope rather than absence of a detail, so a
    malformed ECS event is never mistaken for a sweep trigger.
    """
    return event.get("detail-type") == "Scheduled Event" or event.get("source") == "aws.events"


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    ecs = boto3.client("ecs")
    relaunch = _worker_relauncher(ecs)

    # Two triggers, one function: an ECS STOPPED event means a task DIED,
    # while the scheduled tick catches the case no event ever reports - a
    # task that is still RUNNING but has stopped serving its number.
    if _is_scheduled_tick(event):
        with get_connection() as conn:
            relaunched = sweep_stale_sessions(conn, relaunch, _task_stopper(ecs))
        logger.info("worker_supervisor sweep relaunched=%d", len(relaunched))
        return {"action": "swept", "relaunched": relaunched}

    with get_connection() as conn:
        result = process_stop_event(conn, event, relaunch)
    logger.info("worker_supervisor tick action=%s reason=%s", result.get("action"), result.get("reason"))
    return result


# The Docker CMD points Lambda at worker_supervisor.handler.handler (the
# repo convention for every Image function here); lambda_handler is the
# explicit descriptive name. Same callable, both entrypoints resolve.
handler = lambda_handler
