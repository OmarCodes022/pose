# posé · AI receptionist for WhatsApp

**An AI agent that answers your customers on WhatsApp, books their appointments, and hands control back to you the moment it matters.**

Built for independent service providers (massage therapists, hairdressers, beauticians) who get hundreds of WhatsApp messages a day. The agent greets customers, presents services and prices, books a slot in the provider's real calendar, collects details, and asks the customer to reconfirm before the appointment. The provider runs everything from a mobile app: a WhatsApp-style inbox, a customer CRM, a calendar, and full control over how the AI behaves.

> Full auto by default. From the customer's pre-appointment confirmation onwards, nothing is sent without the provider's approval.

<!-- Screenshots of the app (inbox, conversation with approval card, calendar) go here -->

## Features

**AI agent**
- Runs a provider-defined conversation flow: greeting, service choice, slot booking, details, reconfirmation.
- **Draft and approval engine**: once approval is required, the agent drafts and the provider approves, edits, regenerates or rejects. Every draft version is stored.
- Tool-calling loop on **Amazon Bedrock** (`converse` API), with tools that read services, check availability and create bookings.
- **Language whitelist and booking rules enforced in code**, not only in the prompt.
- Layered prompt-injection defenses and a global AI kill switch.

**Mobile app (React Native + Expo)**
- **Inbox**: conversation list, unread filter, WhatsApp connection status, take over or resume the AI per conversation.
- **Conversation view**: text, images, audio and documents; edit and delete messages; the approval card inline.
- **Customer sheet**: call, open chat, block, booking stats and visit history.
- **Calendar**: day and week views, create, confirm, reschedule and cancel bookings.
- **Services, hours and flow editor**: full CRUD, reordering, enable and disable.
- **Settings**: booking rules, address, AI tone toggles, data export and delete-everything.
- Google sign-in through Cognito, WhatsApp linking from the app.

**Platform**
- **Multi-tenant** Postgres with row-level security: every query is tenant-scoped.
- **WhatsApp transport** on Baileys, one isolated worker per provider on ECS Fargate, launched on demand and supervised automatically.
- Booking state machine swept by a dedicated Lambda (no LLM involved).
- Push notifications to the provider for approvals and new bookings.

## Architecture

```
 Customer on WhatsApp
        |
        v
 Baileys worker (ECS Fargate, one per provider)
        |   SQS
        v
 agent_runner Lambda  <-->  Amazon Bedrock (converse + tools)
        |
        v
 Postgres (RDS, row-level security)  <--  booking_sweeper Lambda
        ^
        |   REST + WebSocket (API Gateway)
 api Lambda  <-->  Mobile app (Expo)  <--  notifier Lambda (push)
```

| Path | What |
|---|---|
| `app/` | React Native + Expo mobile app |
| `services/api/` | REST and WebSocket API Lambda |
| `services/agent_runner/` | Bedrock tool loop that drives each conversation |
| `services/booking_sweeper/` | Booking state machine sweeps |
| `services/notifier/` | Push notification fan-out |
| `services/worker_supervisor/` | Relaunches WhatsApp workers when they stop |
| `services/shared/` | Tenant-scoped DB access and config loading |
| `transport/baileys-worker/` | Node/TypeScript WhatsApp transport |
| `db/` | Postgres migrations and row-level security policies |
| `infra/sam/` | AWS SAM templates: Lambdas, SQS, Cognito, RDS, networking |
| `SPEC.md` | Full product and system specification |
| `ROADMAP.md` | Feature status and what is left to build |

**Why Python and TypeScript?** The Lambda services are Python. The WhatsApp transport is TypeScript because Baileys is Node-only; it runs on Fargate and talks to everything else through SQS, so the two never mix.

## Running it

Requirements: Python 3.12+, [`uv`](https://docs.astral.sh/uv/), Node 20+, `aws-sam-cli`, Postgres 16 for local tests.

```bash
make test        # Python (pytest), worker (vitest) and app (jest) test suites
make lint        # ruff on the Python services
make build       # SAM build
make deploy      # deploy the stack to your AWS account
```

To run the app against your own deployment, set the API, WebSocket and Cognito values in `app/app.json` under `extra`. Database migrations live in `db/`; Python tests that need a database run when `TEST_DATABASE_URL` is set.

## Status

The app, API, agent, WhatsApp worker and infrastructure run end to end on a dev environment. See [ROADMAP.md](./ROADMAP.md) for what is still missing (SMS channel, UI translations, a few edit screens).
