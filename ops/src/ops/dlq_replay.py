#!/usr/bin/env python3
"""DLQ replay (SPEC.md section 15 Phase 5: "DLQ replay tooling").

Every queue in this platform (inbound, outbound, notif, draft-actions,
send-result - infra/sam/template.yaml) has a matching dead-letter
queue that messages land in once maxReceiveCount retries are
exhausted. Wraps SQS's native message-move-task API - the same
mechanism AWS's own console "start DLQ redrive" button uses - rather
than hand-rolling a receive/send/delete loop, which could not
correctly preserve FIFO message group ordering and deduplication
(outbound-queue and its DLQ are FIFO) without parsing every message
body per queue.
"""
from __future__ import annotations

import argparse
from typing import Any, Protocol

import boto3


class SqsClient(Protocol):
    def start_message_move_task(self, **kwargs: Any) -> dict[str, Any]: ...
    def list_message_move_tasks(self, **kwargs: Any) -> dict[str, Any]: ...
    def cancel_message_move_task(self, **kwargs: Any) -> dict[str, Any]: ...
    def get_queue_attributes(self, **kwargs: Any) -> dict[str, Any]: ...


def queue_arn(sqs: SqsClient, queue_url: str) -> str:
    response = sqs.get_queue_attributes(QueueUrl=queue_url, AttributeNames=["QueueArn"])
    return response["Attributes"]["QueueArn"]


def start_replay(sqs: SqsClient, dlq_arn: str, destination_arn: str | None = None) -> str:
    """Starts moving every message currently on the DLQ back onto its
    redrive source queue (or destination_arn, if given). Returns the
    task handle used to check status or cancel."""
    kwargs: dict[str, Any] = {"SourceArn": dlq_arn}
    if destination_arn:
        kwargs["DestinationArn"] = destination_arn
    response = sqs.start_message_move_task(**kwargs)
    return response["TaskHandle"]


def replay_status(sqs: SqsClient, dlq_arn: str) -> list[dict[str, Any]]:
    response = sqs.list_message_move_tasks(SourceArn=dlq_arn)
    return response.get("Results", [])


def cancel_replay(sqs: SqsClient, task_handle: str) -> None:
    sqs.cancel_message_move_task(TaskHandle=task_handle)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Replay messages from a dead-letter queue back onto its source queue.")
    parser.add_argument("--queue-url", required=True, help="The DLQ's URL")
    subparsers = parser.add_subparsers(dest="command", required=True)
    subparsers.add_parser("start", help="Start replaying every message on the DLQ")
    subparsers.add_parser("status", help="Show any in-progress or recent replay tasks for this DLQ")
    cancel_parser = subparsers.add_parser("cancel", help="Cancel an in-progress replay task")
    cancel_parser.add_argument("--task-handle", required=True)

    args = parser.parse_args(argv)

    sqs = boto3.client("sqs")
    dlq_arn = queue_arn(sqs, args.queue_url)

    if args.command == "start":
        task_handle = start_replay(sqs, dlq_arn)
        print(f"started replay task: {task_handle}")  # noqa: T201 - this is a CLI, stdout is the interface
    elif args.command == "status":
        for result in replay_status(sqs, dlq_arn):
            print(result)  # noqa: T201
    elif args.command == "cancel":
        cancel_replay(sqs, args.task_handle)
        print("cancelled")  # noqa: T201
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
