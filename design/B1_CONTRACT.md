# B1 — messaging extras: build contract

Completes the design's message surfaces that Track A had to stub. This doc is
the fixed contract the three B1 agents build against so their layers line up.

## Foundation (already on this branch)
- **Migration `0011_messaging_extras.sql`**: `messages.status`,
  `messages.quoted_wa_message_id`, `message_reactions` table (RLS,
  unique(message_id, actor)), `availability_exceptions.name`. Location =
  existing `messages.kind='location'`; missed-call = `kind='system'` row.
- **Queue envelopes** (`transport/baileys-worker/src/queue.ts`, the typed
  source of truth — the Python producers MUST match these snake_case shapes):
  - `SendOutboundEnvelope.quoted_wa_message_id?` (reply)
  - `ReactOutboundEnvelope` `{action:'react', tenant_id, conversation_id,
    message_id, wa_message_id, emoji}` (emoji '' removes)
  - `ForwardOutboundEnvelope` `{action:'forward', …, wa_message_id,
    to_phone_number}`
  - `MessageStatusEnvelope` `{tenant_id, wa_message_id, status}` on the
    send-result queue; consumer distinguishes by presence of `status`.
- Worker `index.ts` has `react`/`forward` guard branches (currently throw) —
  the worker agent replaces the throws with real Baileys calls.
- Backend is now the **deployed inbound-fix base** (snake_case InboundEnvelope,
  resolve_conversation) — do NOT reintroduce camelCase.

## Agent partition (disjoint directories — parallel-safe)

### Agent W — worker (`transport/baileys-worker/`)
- Implement the `react` guard: `socket.sendMessage(jid, {react:{text:emoji,
  key}})`; empty emoji removes. Publish the reaction's own wa id if needed.
- Implement `forward`: resend the source message content to `to_phone_number`.
- Reply: on `send`, when `quoted_wa_message_id` set, pass Baileys `quoted`.
- Subscribe to `messages.update` → publish `MessageStatusEnvelope` (map
  Baileys status → 'sent'|'delivered'|'read').
- Subscribe to `call` events → publish an inbound system/`missed_call` marker
  (reuse the inbound path or a notif) so agent_runner can record a row.
- Location `kind:'location'` on send.
- Keep it snake_case; add vitest coverage.

### Agent S — services (`services/api` + `services/agent_runner`)
- Outbound producers: api/conversation-actions endpoints (or agent path) that
  enqueue `react`/`forward`/quoted-`send` envelopes.
- Consume `MessageStatusEnvelope` on send-result → `UPDATE messages SET
  status WHERE wa_message_id` (RLS tenant_scope). Extend `process_send_result`
  to branch on `status`.
- Inbound: record customer reactions into `message_reactions`; record
  missed-call rows (kind='system').
- Fix the Track-A API-shape gaps (see BACKEND_GAP_LEDGER "Track A findings"):
  expose `customers.created_at` + locale on `/customers/{id}`; service price
  on booking history; `phone_number` + `tags` on `/conversations` summary +
  `/customers?search`; `name` on availability exceptions.
- Wire `POST/PATCH` for reactions; add pytest.

### Agent A — app (`app/`, conversation area)
- `MessageActionsSheet`: wire the reaction row → react envelope endpoint;
  Reply → quote-compose (show quoted preview, send with quoted id); Forward →
  contact/target picker → forward endpoint. Remove the "Track B no-op" markers.
- Render real per-message `status` ticks (✓/✓✓, read tint) from `messages.status`.
- Render the missed-call card from the system row; render location messages.
- Show reactions on bubbles (from `message_reactions`).
- Keep tsc + tests green; use existing `anim/`.

## Sequencing
W and S can run in parallel (disjoint dirs, shared contract above). A wires
against the endpoints S exposes — start A after S's endpoint shapes are known
(or stub the client and reconcile). Deploy (migration → worker image → api
image) after consolidation; then emulator + real-device verify.
