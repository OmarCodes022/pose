# Architecture

[← Back to README](../README.md) · [Features](./FEATURES.md) · [Development](./DEVELOPMENT.md)

posé is a serverless backend on AWS, a long-running WhatsApp transport on ECS Fargate, and a React Native app. Everything talks through SQS queues, so each piece can fail, retry and scale on its own.

## The big picture

```mermaid
flowchart LR
    C(["📱 Customer<br/>on WhatsApp"])

    subgraph Fargate["ECS Fargate"]
        W["Baileys worker<br/>one task per provider"]
    end

    subgraph Queues["Amazon SQS"]
        IQ[["inbound"]]
        OQ[["outbound (FIFO)"]]
        DQ[["draft-actions"]]
        SQ[["send-result"]]
        NQ[["notif"]]
    end

    subgraph Lambdas["AWS Lambda"]
        AR["agent_runner<br/>tool loop + language gate"]
        API["api<br/>REST + WebSocket"]
        BS["booking_sweeper<br/>every minute, no LLM"]
        NO["notifier"]
        WS["worker_supervisor"]
    end

    BR{{"Amazon Bedrock<br/>Claude, converse API"}}
    DB[("PostgreSQL 16<br/>row-level security")]
    S3[("S3 media<br/>KMS encrypted")]
    APP(["📲 posé app<br/>Expo / React Native"])

    C <--> W
    W -- inbound message --> IQ --> AR
    AR <--> BR
    AR -- reply --> OQ --> W
    W -- delivery result --> SQ --> AR
    W --> S3
    AR <--> DB
    API <--> DB
    API -- approve / edit / regenerate --> DQ --> AR
    AR --> NQ
    BS --> NQ
    BS <--> DB
    NQ --> NO
    NO -- Expo push + WebSocket --> APP
    APP <-->|REST + WebSocket| API
    API -- "ecs:RunTask" --> W
    WS -- relaunch --> W
```

## Components

| Component | Where | Role |
|---|---|---|
| `transport/baileys-worker` | ECS Fargate, Node 20, TypeScript | Holds one provider's WhatsApp session (Baileys). Pushes inbound messages to SQS, sends outbound replies with human-like pacing, stores media in S3. |
| `services/agent_runner` | Lambda, Python | Consumes inbound messages, draft actions and send results. Runs the Bedrock tool loop, enforces the language gate and booking rules, writes messages, drafts and bookings. |
| `services/api` | Lambda behind API Gateway (REST + WebSocket) | Everything the app does: inbox, conversations, customers, bookings, services, hours, flow, settings, export, WhatsApp linking. Cognito JWT auth. |
| `services/booking_sweeper` | Lambda, EventBridge `rate(1 minute)` | Moves bookings through their time-based states. No Bedrock permission at the IAM level. |
| `services/notifier` | Lambda | Fans out notification events as Expo push messages and live WebSocket updates. |
| `services/worker_supervisor` | Lambda, ECS events + `rate(2 minutes)` | Relaunches WhatsApp workers that died or hang. |
| `services/shared` | Python package | Tenant-scoped DB access, config loading, language detection, audit log. |
| `db/` | Postgres 16 | Plain SQL migrations plus a small runner. |
| `infra/sam/` | AWS SAM | `template.yaml` for the app stack, `network.yaml` for a minimal VPC. |
| `ops/` | Python CLI | Dead-letter queue replay. |

Every queue has a dead-letter queue with a CloudWatch alarm on its depth. Alarms (DLQs, sweeper and supervisor errors, RDS connection saturation) go to an SNS ops topic.

## A message, end to end

```mermaid
sequenceDiagram
    autonumber
    participant C as Customer
    participant W as Baileys worker
    participant AR as agent_runner
    participant BR as Bedrock
    participant DB as Postgres
    participant P as Provider app

    C->>W: "Hi, free tomorrow at 3pm?"
    W->>AR: SQS inbound
    AR->>DB: load tenant, flow, customer, history
    AR->>BR: converse (system prompt + tools)
    BR-->>AR: tool call: check_availability
    AR->>DB: compute slots
    AR->>BR: tool result
    BR-->>AR: reply text
    AR->>AR: language gate (retry once, else draft)
    AR->>W: SQS outbound (FIFO per conversation)
    W->>C: typing... then the reply
    AR-->>P: live update (notif queue, notifier, WebSocket)
```

A few details that matter:

- **Burst collection.** Customers often send three short messages in a row. Each one triggers the Lambda, but only the latest unprocessed message actually calls the agent, and it answers the whole burst at once.
- **Tool loop.** The agent uses the raw Bedrock `converse` API with an owned loop. Tools: `get_services`, `check_availability`, `set_captured_data`, `complete_flow_step`, `create_tentative_booking`, `save_customer_detail`. Unknown tools and unexpected parameters are rejected by the executor. An optional direct Anthropic API fallback can kick in on Bedrock throttling.
- **No destructive tools.** The model has no tool to edit or cancel a booking. Changes to existing bookings come from the provider in the app or go through an approval draft.
- **Language gate.** Inbound language is detected locally with `lingua` (no LLM call). The conversation's active language can only switch to a language on the provider's whitelist. Every outbound reply is checked: on mismatch the agent gets one retry, and a second failure becomes a draft for the provider instead of a message to the customer.
- **Outbound ordering.** The outbound queue is FIFO with the conversation as message group, so replies stay in order per conversation and run in parallel across conversations.

## The approval flow

Full auto ends the moment it matters. When a customer with an upcoming booking writes inside the confirmation window, the agent pauses on that conversation, drafts a reply and the provider gets a push notification.

```mermaid
stateDiagram-v2
    [*] --> tentative: agent books
    tentative --> awaiting_customer_confirmation: sweeper, T minus window
    awaiting_customer_confirmation --> confirmation_pending_approval: customer writes
    awaiting_customer_confirmation --> expired: no message by start time
    confirmation_pending_approval --> confirmed: provider approves
    confirmation_pending_approval --> cancelled: provider rejects
    confirmation_pending_approval --> rescheduled_pending: provider proposes a time
    rescheduled_pending --> tentative
    confirmed --> completed
    confirmed --> no_show
```

On every draft the provider can send it as is, edit it, regenerate it with a written instruction, or reject it. App actions go to the `draft-actions` queue and are processed by `agent_runner`. Every draft version is stored. Time-based transitions (entering the confirmation window, expiring, approval timeouts) belong to `booking_sweeper`.

## Multi-tenancy and row-level security

One provider is one tenant. Isolation is enforced by the database, not only by the application:

- Every tenant-scoped table has RLS enabled with a `tenant_isolation` policy keyed on `current_setting('app.tenant_id')`. `tenants` and `schema_migrations` are the only tables without it.
- All code reaches tenant data through `shared.db.tenant_scope()`, which runs `set_config('app.tenant_id', ..., true)` inside the transaction. Without it, RLS returns no rows.
- Background jobs (sweeper, supervisor) loop over tenants and run each tenant's work inside its own `tenant_scope`, rather than using a role that bypasses RLS.
- On top of RLS, the agent's tool executor scopes every call to the current tenant and the current conversation's customer.
- The app holds no AI keys or session secrets. It authenticates to the API with a Cognito JWT and only ever talks to the API.

## WhatsApp worker lifecycle

```mermaid
flowchart TD
    A["Provider taps Link WhatsApp"] --> B["API stops any previous worker"]
    B --> C["API calls ecs:RunTask<br/>with the tenant id as override"]
    C --> D["Worker starts, writes QR code<br/>or pairing code to wa_sessions"]
    D --> E["Provider scans QR or types the code"]
    E --> F["Linked: session state saved,<br/>envelope encrypted with KMS"]
    F --> G["Running: heartbeat, inbound to SQS,<br/>outbound with typing delay + jitter"]
    G -- "task stops unexpectedly" --> H["worker_supervisor<br/>ECS STOPPED event"]
    G -- "heartbeat stale" --> I["worker_supervisor<br/>2 minute liveness sweep"]
    H --> C
    I --> C
```

- **On demand, one per tenant.** The API launches a Fargate task from a shared task definition and passes the tenant id as a container override. The task ARN is recorded on the tenant's `wa_sessions` row.
- **Linking.** Both QR code and "link with phone number" pairing codes are supported, so a provider can link from the same phone the app runs on.
- **Session persistence.** Baileys auth state is envelope encrypted with a dedicated KMS key and stored in Postgres, so a restarted worker reconnects without a new scan.
- **Human-like sending.** Before each reply the worker shows typing presence and waits a delay proportional to the message length plus random jitter. The platform only ever replies to inbound messages.
- **Supervision.** `worker_supervisor` relaunches a worker after an unexpected stop (crash, OOM, failed start) but never fights a deliberate stop such as a re-link or redeploy. A liveness sweep every two minutes catches workers that hang while still `RUNNING`. Only sessions that want a worker (`linked` or `connecting`) and hold real credentials are relaunched; `disconnected` and `banned` sessions are left alone.
- **Superseded workers exit.** If a newer worker owns the session, the old one notices on its heartbeat and stops.

## Infrastructure notes

- Region and naming are parameterized: resources are named `rdv-{resource}-{env}`, secrets live under SSM `/app/{env}/...`.
- All Lambdas are container images. Build them without provenance or SBOM attestations (`BUILDX_NO_DEFAULT_ATTESTATIONS=1`), otherwise Lambda fails at cold start.
- `network.yaml` is a deliberately small pilot VPC: private subnets and a single NAT instance instead of a managed NAT Gateway. RDS is private and only reachable from inside the VPC.
- IAM is least privilege per component: only `agent_runner` can call Bedrock.

For the full design rationale see [SPEC.md](../SPEC.md).
