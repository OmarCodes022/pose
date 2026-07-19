# ops/

Operational tooling that is not part of any deployed Lambda/ECS
service (SPEC.md section 15 Phase 5).

- `dlq_replay.py` - replays messages from a dead-letter queue back
  onto its source queue via SQS's native message-move-task API, once
  whatever caused the original failures is fixed. Every queue in this
  platform has a matching DLQ (`infra/sam/template.yaml`):
  `rdv-inbound-dlq-{env}`, `rdv-outbound-dlq-{env}.fifo`,
  `rdv-notif-dlq-{env}`, `rdv-draft-actions-dlq-{env}`,
  `rdv-send-result-dlq-{env}`.

## Usage

```
python3 -m ops.dlq_replay --queue-url <dlq-url> start
python3 -m ops.dlq_replay --queue-url <dlq-url> status
python3 -m ops.dlq_replay --queue-url <dlq-url> cancel --task-handle <handle>
```

Requires AWS credentials with `sqs:StartMessageMoveTask`,
`sqs:ListMessageMoveTasks`, `sqs:CancelMessageMoveTask`, and
`sqs:GetQueueAttributes` on the relevant queues - not granted to any
deployed Lambda role on purpose, this is an operator running it by
hand, not application code.
