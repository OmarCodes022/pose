# Development

[← Back to README](../README.md) · [Architecture](./ARCHITECTURE.md) · [Features](./FEATURES.md)

## Requirements

| Tool | Version | Used for |
|---|---|---|
| Python | 3.12+ | Lambda services, migrations |
| [uv](https://docs.astral.sh/uv/) | recent | Python workspace, tests, lint |
| Node.js | 20+ | App and WhatsApp worker |
| Docker (with buildx) | recent | Lambda and worker images |
| AWS SAM CLI + AWS CLI | recent | Build and deploy |
| PostgreSQL | 16 | Database-backed tests (optional) |

## Repo layout

```
app/                     Expo / React Native app
services/<svc>/          Python Lambdas: api, agent_runner, booking_sweeper,
                         notifier, worker_supervisor, plus shared
transport/baileys-worker WhatsApp transport (TypeScript, Fargate)
db/                      SQL migrations + apply_migrations.py
infra/sam/               template.yaml (app stack), network.yaml (VPC)
ops/                     DLQ replay tool
```

## Make targets

Run from the repo root. `ENV` defaults to `dev`.

| Target | What it does |
|---|---|
| `make test` | `uv run pytest` in every Python service and `shared`, then the worker's vitest suite |
| `make lint` | `ruff check` in every Python service, then the worker's `tsc --noEmit` |
| `make build` | `sam build` on `infra/sam/template.yaml` |
| `make deploy` | `make build`, then `sam deploy --config-env $(ENV)` |
| `make update FN=<function>` | `sam sync --code` for one function, without a full stack deploy |
| `make db-migrate` | `db/apply_migrations.py --env $(ENV)` |

`make test` and `make lint` do not cover the app or `worker_supervisor`; run those directly (below).

## Tests per component

| Component | Directory | Tests | Typecheck | Lint |
|---|---|---|---|---|
| App | `app/` | `npm test` (jest) | `npx tsc --noEmit` | `npm run lint` |
| Worker | `transport/baileys-worker/` | `npm test` (vitest) | `npx tsc --noEmit` | `npm run lint` |
| Python services | `services/<svc>/` | `uv run pytest` | | `uv run ruff check .` |

- Run `npm install` in `app/` and `transport/baileys-worker/` on a fresh checkout.
- Python tests that need a database **skip** unless `TEST_DATABASE_URL` points at a Postgres 16 instance. They are not failures. Unit tests run without it.

```bash
export TEST_DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DB_NAME
make test
```

- The app's jest setup (`app/jest.setup.js`) mocks fonts, safe area insets, audio and `expo-constants`. Screens draw their own headers, so screen tests need a `NavigationContainer` wrapper.

## Configuring the app

The app reads its backend from `app/app.json` under `expo.extra`. Fill in the values from your stack's outputs (`aws cloudformation describe-stacks --stack-name rdv-<env> --query 'Stacks[0].Outputs'`):

```jsonc
"extra": {
  "cognitoDomain":   "https://YOUR_DOMAIN_PREFIX.auth.YOUR_REGION.amazoncognito.com", // UserPoolHostedUiDomain
  "cognitoClientId": "YOUR_COGNITO_CLIENT_ID",                                       // UserPoolClientId
  "cognitoRegion":   "YOUR_REGION",
  "apiBaseUrl":      "https://YOUR_API_ID.execute-api.YOUR_REGION.amazonaws.com/dev/", // RestApiUrl
  "wsApiUrl":        "wss://YOUR_WS_API_ID.execute-api.YOUR_REGION.amazonaws.com/dev/", // WebSocketUrl
  "eas": { "projectId": "YOUR_EAS_PROJECT_ID" }
}
```

The Cognito app client redirects to `rdv://redirect` (the app's `scheme` is `rdv`). The template enables only Cognito's own identity provider; to use the "Continue with Google" button, add a Google identity provider to the user pool and enable it on the app client.

The app targets **Expo SDK 57**. Check the [versioned Expo docs](https://docs.expo.dev/versions/v57.0.0/) before using a non-trivial Expo API.

## Database migrations

Migrations are plain SQL files in `db/migrations/`, applied in order and tracked in a `schema_migrations` table.

```bash
DATABASE_URL=postgres://USER:PASSWORD@HOST:5432/DB_NAME make db-migrate ENV=dev
```

- Always apply a migration **before** deploying code that reads its new columns.
- RDS is private. From your machine, reach it through a tunnel into the VPC (for example an SSM port forward via the NAT instance), then point `DATABASE_URL` at the local end of the tunnel. RDS forces SSL.
- Every new tenant-scoped table needs RLS enabled and a `tenant_isolation` policy, like the existing ones.

## Deploying to your own AWS account

Pick a region where Amazon Bedrock offers the Claude models you want, and enable model access in the Bedrock console first.

**1. Network.** `network.yaml` creates a small VPC with private subnets and a single NAT instance. It lives outside the app stack on purpose.

```bash
aws cloudformation deploy \
  --template-file infra/sam/network.yaml \
  --stack-name rdv-network-dev \
  --parameter-overrides Env=dev
```

Its outputs map to the app stack's parameters: `PrivateSubnetIds` to both `LambdaSubnetIds` and `DbSubnetIds`, `AppSecurityGroupId` to `LambdaSecurityGroupIds`, `DbSecurityGroupId` to `DbSecurityGroupId`. These are deliberately not in `samconfig.toml`.

**2. App stack.** Build images without attestations (Lambda cannot start images that carry them), then deploy with your VPC values:

```bash
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
make build
sam deploy --config-env dev --parameter-overrides \
  Env=dev \
  LambdaSubnetIds=subnet-AAAA,subnet-BBBB \
  DbSubnetIds=subnet-AAAA,subnet-BBBB \
  LambdaSecurityGroupIds=sg-APP \
  DbSecurityGroupId=sg-DB
```

`samconfig.toml` has `dev`, `staging` and `prod` configs; resources are named `rdv-<resource>-<env>`.

**3. Parameters.** Services read configuration from SSM under `/app/<env>/`:

| Parameter | Type | Notes |
|---|---|---|
| `/app/<env>/db/url` | SecureString | Full Postgres URL. The RDS master password is managed in Secrets Manager. |
| `/app/<env>/bedrock/model_id` | String | Conversation model (inference profile id) |
| `/app/<env>/bedrock/haiku_model_id` | String | Small model for the confirmation classifier |
| `/app/<env>/anthropic/api_key` | SecureString | Optional direct API fallback |

**4. Migrations.** Apply them as described above.

**5. WhatsApp worker image.** The stack creates an ECR repository `rdv-baileys-worker-<env>` and a task definition that runs its `:latest` tag. Build and push it:

```bash
cd transport/baileys-worker
docker buildx build --platform linux/amd64 --provenance=false --sbom=false \
  -t YOUR_ACCOUNT_ID.dkr.ecr.YOUR_REGION.amazonaws.com/rdv-baileys-worker-dev:latest --push .
```

Workers are launched by the API when a provider links WhatsApp; there is nothing to start by hand.

**6. Iterate.** `make update FN=<function-name>` syncs one function's code. For the dead-letter queues, `ops/` has a replay tool (see `ops/README.md`).
