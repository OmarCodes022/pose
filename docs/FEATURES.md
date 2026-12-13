# Features

[← Back to README](../README.md) · [Architecture](./ARCHITECTURE.md) · [Development](./DEVELOPMENT.md)

Everything below is built and wired end to end unless it sits under [Not built yet](#-not-built-yet).

## 🤖 AI agent

- **Provider-defined conversation flow.** Greeting, service choice, slot, customer details, reconfirmation instructions. Steps can be reordered, edited, added and disabled; the agent tracks which step each conversation is on and what it has captured.
- **Real bookings.** The agent reads services and computed availability, then creates a tentative booking in the provider's calendar. It has no tool to edit or cancel a booking.
- **Customer-initiated confirmation.** Customers are asked to reconfirm shortly before their appointment. When they do, the AI pauses on that conversation and the provider decides.
- **Draft and approval engine.** Approve, reject or propose another time, then send as is, edit, or regenerate with a written instruction. Every draft version is stored.
- **Approval timeouts.** If the provider does not act in time, the booking either holds or auto-approves, per provider setting.
- **Language whitelist, enforced in code.** Local language detection on every message, a per-conversation active language that only switches to languages the provider speaks, and an outbound check that retries once and otherwise escalates to a draft.
- **Booking rules in code.** Computed availability, no past bookings, no overlap with confirmed slots and an overbooking cap on tentatives are checked by the executor, not left to the prompt.
- **Burst handling.** Several quick messages from a customer get one coherent reply.
- **Personality settings.** Tutoiement and emoji preferences feed the agent's prompt.
- **Address sharing.** A public studio address is part of the agent's context; a private one is sent automatically only after a booking is confirmed.
- **Kill switches.** A global AI off switch plus take over and resume per conversation.
- **Prompt-injection defenses.** Tool scoping per tenant and customer, schema validation of tool parameters, customer messages treated as data.

## 📱 Mobile app (Expo / React Native)

- **Inbox.** Conversation list with All, Unread, Needs approval and Archived filters; pin, mute, archive and mark unread; WhatsApp offline banner; start a new chat.
- **Conversation.** Text, images, voice notes and documents; delivery ticks; edit and delete sent messages; attach images; inline approval card.
- **Customer sheet.** Call, open chat, block and unblock, editable tags and private notes, booking stats and visit history, WhatsApp name and photo.
- **Calendar.** Day and week views; create, confirm, reschedule and cancel bookings; booking detail with links to the chat and the contact.
- **Services, hours and flow editor.** Full create, edit, reorder, enable and disable.
- **Settings.** Booking rules, studio address and its visibility, profile, AI tone pickers, app language, data export and delete everything (type to confirm).
- **Onboarding.** Step by step setup: basics, services, availability, flow, rules, address, AI, WhatsApp connection.
- **WhatsApp linking** by QR code or pairing code, live connection status and re-link.
- **Five UI languages**: English, French, Spanish, Portuguese and Russian.
- **Realtime** updates over WebSocket and push notifications for approvals and new bookings.
- **Sign-in** through Amazon Cognito (hosted UI with a Google button, plus email and password).

## ☁️ Platform

- **Multi-tenant Postgres** with row-level security on every tenant table.
- **One WhatsApp worker per provider** on ECS Fargate, launched on demand, with sessions encrypted with KMS and restored on restart.
- **Self-healing workers.** Automatic relaunch after a crash and a liveness sweep for hung workers.
- **Human-like sending.** Typing presence and a length-based delay with jitter before every reply; reply-only, never cold outbound.
- **Booking state machine** driven by a one-minute sweeper Lambda with no LLM access.
- **Queues everywhere.** SQS between every component, FIFO per conversation for outbound, a dead-letter queue and alarm on each, plus a DLQ replay tool in `ops/`.
- **Least-privilege IAM.** Only the agent can call Bedrock.
- **Audit log** of destructive actions, per-tenant rate limits on costly routes, full data export and deletion.

## 🚧 Not built yet

Checked against the code. [ROADMAP.md](../ROADMAP.md) tracks the redesign in more detail; some items it lists (translations, editable tags and notes, tone pickers, the needs approval filter) have shipped since it was written.

- **SMS channel.** The settings screen exists and honestly shows *not connected*; there is no SMS backend (it needs a phone number provider). The app is WhatsApp only.
- **Conversation retention.** "Keep conversations for" is display only; there is no retention setting or cleanup job yet.
- **Tone and message length in the prompt.** The pickers save to the tenant, but the agent does not read those two fields yet.
- **Official WhatsApp Business API transport.** The transport sits behind an interface designed for a second implementation, but only Baileys exists today.

For the full product design, including what is deliberately out of scope, see [SPEC.md](../SPEC.md).
