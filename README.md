<div align="center">

<!-- Logo: drop a square PNG at docs/logo.png and uncomment -->
<!-- <img src="docs/logo.png" width="96" alt="posé logo" /> -->

# posé

### Your WhatsApp, answered. Your calendar, filled. You stay in control.

An AI receptionist for independent service providers who live in WhatsApp.

![Expo](https://img.shields.io/badge/Expo_57-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React_Native-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white)
![AWS Lambda](https://img.shields.io/badge/AWS_Lambda-FF9900?logo=awslambda&logoColor=white)
![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-01A88D?logo=amazonwebservices&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?logo=postgresql&logoColor=white)

</div>

---

## ✨ How it works

| | |
|---|---|
| 💬 **A customer messages you** | on your normal WhatsApp number. |
| 🤖 **posé replies and books** | presents your services and prices, finds a free slot, books it in your calendar. |
| ✋ **You approve when it matters** | when the customer reconfirms, the AI pauses and drafts. You approve, edit, regenerate or reject. |
| 📱 **You see everything in the app** | inbox, customers, calendar and every AI setting, live. |

## 📸 Screenshots

<p align="center">
  <img src="docs/screenshots/inbox.png" width="250" alt="Inbox" />
  <img src="docs/screenshots/conversation.png" width="250" alt="Conversation with approval card" />
  <img src="docs/screenshots/calendar.png" width="250" alt="Calendar" />
</p>
<p align="center">
  <img src="docs/screenshots/customer.png" width="250" alt="Customer profile" />
  <img src="docs/screenshots/settings.png" width="250" alt="Settings" />
</p>
<p align="center"><sub>Screenshots from the Android app with demo data.</sub></p>

## 🌟 Highlights

| | |
|---|---|
| 🗓️ **Real bookings** in your calendar, never edited or cancelled by the AI | ✅ **Human approval** with full draft history |
| 🌍 **Language whitelist** enforced in code, not just the prompt | 🛑 **Kill switch** plus take over any conversation |
| 🔒 **Multi-tenant** Postgres with row-level security | 🔁 **Self-healing** WhatsApp worker per provider |
| 🔔 **Push and realtime** updates | 🗣️ **App in 5 languages** |

## 🏗️ Architecture

```mermaid
flowchart LR
    C(["💬 Customer"]) <--> W["WhatsApp worker<br/>Fargate, one per provider"]
    W -- SQS --> A["Agent<br/>Lambda"]
    A <--> B{{"Amazon Bedrock"}}
    A -- SQS --> W
    A <--> D[("Postgres + RLS")]
    S["Booking sweeper<br/>Lambda"] <--> D
    API["API<br/>REST + WebSocket"] <--> D
    APP(["📱 posé app"]) <--> API
    N["Notifier"] -- push --> APP
    A --> N
    S --> N
```

## 📚 Docs

| | |
|---|---|
| [Features](docs/FEATURES.md) | Everything that works today, and what is not built yet |
| [Architecture](docs/ARCHITECTURE.md) | Components, message flow, RLS, the WhatsApp worker lifecycle |
| [Development](docs/DEVELOPMENT.md) | Setup, tests, app config, migrations, deploying to your own AWS account |
| [SPEC.md](SPEC.md) | Full product and system specification |
| [ROADMAP.md](ROADMAP.md) | Redesign status and roadmap |

## 🚀 Quick start

```bash
make test     # Python services + WhatsApp worker
make lint
make deploy   # SAM build + deploy (see docs/DEVELOPMENT.md first)
```
