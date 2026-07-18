# AI Receptionist

Platform for independent service providers to run their WhatsApp inbox through an AI agent. Full specification: [SPEC.md](./SPEC.md).

This repo is currently at **Phase 0 (Foundation)** per SPEC.md §15: schema, IaC skeleton, and service stubs only. Nothing is deployed. No Bedrock agent loop, no WhatsApp transport, no app yet.

## Layout

| Path | What |
|---|---|
| `db/` | Postgres schema migrations (§12) and RLS policies (§8.2) |
| `infra/sam/` | SAM template: Lambda functions, SQS queues, IAM roles, Cognito, RDS (§11) |
| `services/shared/` | Shared Python lib: tenant-scoped DB access, SSM config loading |
| `services/agent_runner/` | Lambda: Bedrock `converse` tool loop (stub, real logic in Phase 1) |
| `services/booking_sweeper/` | Lambda: booking state-machine sweep, no LLM (stub, real logic in Phase 2) |
| `services/notifier/` | Lambda: push notification fan-out (stub) |
| `services/api/` | Lambda: REST + WebSocket API for the app (stub, real routes in Phase 3) |
| `transport/baileys-worker/` | Node/TS WhatsApp transport (Baileys), pluggable interface stub (§9.5) |
| `app/` | React Native + Expo mobile app (not scaffolded yet, Phase 3) |

## Why Python *and* TypeScript

Lambda services are Python. The WhatsApp transport (`transport/baileys-worker`) is Node/TS because Baileys (§9.1) is a Node-only library with no Python equivalent; it runs on ECS Fargate, not Lambda, and talks to the rest of the system only through SQS (§11.1), so the language split has no bleed-through.

## Local dev

See `Makefile` for `build` / `deploy` / `update` / `test` / `lint` / `db-migrate` targets.

Requires: Python 3.12+, `uv`, Node 20+, `aws-sam-cli` (for `sam validate`/`sam build`), a local Postgres 16 for schema verification.
