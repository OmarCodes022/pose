# posé — Backend-Gap Ledger

Every design feature → does the backend support it today → what to build.
Decision (user): **build the missing backends too** (not stub). This ledger
sequences that work; UI parity for a feature must not ship before its backend.

Status key:
- ✅ **SUPPORTED** — backend exists; UI just needs to match/verify
- 🟡 **PARTIAL** — some plumbing exists; needs extension
- ❌ **NONE** — no backend; full build required
- 💻 **CLIENT-ONLY** — no backend needed (pure app-side)

Stack recap: `services/api` + `agent_runner`/`booking_sweeper`/`notifier`
Lambdas (Python/psycopg, RLS tenant_scope), `transport/baileys-worker`
(Node, Baileys 7 WhatsApp), Postgres `db/migrations`, SQS
inbound/outbound/notif/send-result.

---

## Wave 0 — VERIFIED against `db/migrations/0001_init.sql` (+0005/0009)

The schema is richer than first assumed. **Confirmed present** (so these
UI-parity agents can run immediately; no backend build):
- `tenants.ai_personality` jsonb = tone/tutoiement/length/emoji → **behavior ✅**
- `tenants`: confirmation_window_min, approval_timeout_min,
  approval_timeout_behavior (hold/auto_approve), overbook_ratio,
  quiet_hours → **rules ✅ (all 5 fields)**
- `tenants.app_locale`, `languages`, `default_language`, `owner_name` → **applang/behavior/profile ✅ backed** (app just lacks i18n wiring)
- `services`: `labels` (per-lang name/desc), `buffer_min`, price_min/max,
  `ai_notes`, `active`, `sort_order` → **services + serviceEdit ✅**
- `availability_rules` + `availability_exceptions` → **hours ✅**
- `flow_steps` (key/goal/instructions-per-lang/required/enabled/data_captured)
  → **flow ✅** (verify a `sort_order` for reorder)
- `customers`: `tags`, `notes`, `blocked`, `vip_note`,
  no_show/expired/visit counts → **customer ✅ (tags/notes/block/stats)**
- `conversations`: `current_step`, `completed_steps`, `captured_data`
  → **conversation flow-progress bar ✅ backed**
- `bookings` full state machine + `state_history` → **calendar ✅**
- `tenants` address cols (0009) → **address ✅**

**Confirmed ABSENT** (real ❌ builds — the true scope):
`messages` has kind (text/image/audio/document/system) + edited + deleted,
but **NO** status(sent/delivered/read), **NO** reaction, **NO** quoted/reply,
**NO** channel, **NO** 'location' kind. No SMS anywhere. → the genuine
backend work is concentrated in **messaging extras + SMS + GDPR**, not config.

---

## A. Conversation / messaging

| Feature | Design | Status | Build required |
|---|---|---|---|
| Inbound text | conversation | ✅ | worker→inbound queue→agent_runner→messages (done) |
| Outbound text (AI + manual) | conversation | ✅ | outbound queue→worker sendMessage (done; `kind` fix landed) |
| **Edit** own sent msg | msgMenu | ✅ | `EditOutboundEnvelope` + `wa_message_id` exist (SPEC 10.2) — wire UI to it |
| **Delete** own sent msg | msgMenu | ✅ | `DeleteOutboundEnvelope` exists — wire UI |
| **Reactions** (❤️👍😊🙏✅😮) | msgMenu | ❌ | migration `message_reactions` (or `messages.reaction`); worker `sendReaction` via Baileys `relayMessage`/`sendMessage({react})`; new outbound envelope `react`; api/agent path; inbound reaction capture. **New build.** |
| **Reply** (quote) | msgMenu | ❌ | `messages.quoted_wa_message_id`; worker sets `quoted` on send; UI quote preview. Baileys supports `quoted`. |
| **Forward** | msgMenu | ❌ | worker forward (Baileys `forward`); pick-target UI; new envelope. |
| **Copy** | msgMenu | 💻 | clipboard only — no backend |
| Per-message **send status** (✓ sent/✓✓ delivered/read) | bubbles | 🟡 | `messages.status` column + worker subscribes to Baileys `messages.update` → send-result queue → update. Today only `wa_message_id` is stored. |
| **AI-replying / typing** indicator | conversation | 🟡 | derive from `ai_status='auto'` + last msg customer (app-side ok); optional Baileys `sendPresenceUpdate('composing')` for realism. |
| **Attach**: Photo/Document | attach menu | 🟡 | outbound `media_s3_key` + `kind` exist; needs app upload → S3 → outbound media; worker media send path verify. |
| **Attach**: Camera | attach menu | 🟡 | same as Photo (capture→S3). |
| **Attach**: Location | attach menu | ❌ | Baileys location message; new `kind='location'`; UI map/coords. |
| Missed-call card | conversation | ❌ | Baileys `call` events → worker → a `call_events`/message row; render card. |
| Flow progress bar (Greeting…Confirm) | conversation | 🟡 | needs per-conversation flow-state tracking (which steps done) surfaced from agent_runner; verify a source exists or add `conversations.flow_state`. |

## B. Inbox / approvals

| Feature | Design | Status | Build |
|---|---|---|---|
| Conversation list + unread + presence | inbox | ✅ | conversations table (done); verify presence dot source |
| APPROVE chip / awaiting-approval | inbox/conversation | ✅ | draft-actions + confirmation approval (SPEC 6) exists |
| Approval-filter banner | inbox | 🟡 | client filter over existing pending drafts — verify count source |
| Channel glyph (WA vs SMS per row) | inbox | 🟡 | needs a `channel` on conversation/message — trivial once SMS exists |

## C. Customer

| Feature | Design | Status | Build |
|---|---|---|---|
| Contact detail + stats (total/done/no-show/cancelled) | customer | 🟡 | derive from bookings; verify aggregate query exists |
| Editable tags | customer | 🟡 | `customers.tags` (array) — verify column + api PATCH (#adf70cc8 added UI) |
| Editable private notes | customer | 🟡 | `customers.notes` — verify column + api PATCH |
| Booking history w/ status badges | customer | ✅ | bookings table + status |
| Call / Block actions | customer | ❌ | Block = new `customers.blocked`; Call = tel: (client) |

## D. Calendar / bookings

| Feature | Design | Status | Build |
|---|---|---|---|
| Day/Week timeline | calendar | ✅ | bookings query by range |
| NOW marker | calendar | 💻 | client (current time) |
| Booking detail sheet | calendar | ✅ | booking row |
| Confirm / Reschedule / Cancel | booking sheet | ✅ | bookings + booking_sweeper |
| New booking (manual, skip AI) | newBooking | ✅ | api create booking |

## E. Studio config (Settings sub-screens)

| Feature | Design | Status | Build |
|---|---|---|---|
| Services CRUD (+ per-lang name/instructions, buffer) | services/serviceEdit | 🟡 | services table — verify buffer + per-language columns + Add/reorder api |
| Availability (weekly hours + exceptions) | hours | 🟡 | verify `availability`/`hours` + `exceptions` tables + api |
| Conversation flow (steps toggle + reorder) | flow | 🟡 | verify a flow-config table/JSON + api; reorder persistence |
| AI & languages (tone/length/tu/emoji + whitelist/default) | behavior | 🟡 | LanguageGate uses whitelist+default (✅); tone/length/tu/emoji need tenant-settings columns |
| Booking rules (window/timeout/hold-auto/overbooking/quiet-hours) | rules | 🟡 | booking_sweeper consumes some; verify all 5 persisted |
| Address & access (address, notes, share-after-confirm) | address | 🟡 | tenant columns + notifier honors "share only after confirm" |
| AI kill switch (global pause) | settings | ✅ | `ai_globally_paused` (used in agent_runner) |
| Profile (name/role/city) | settings | 🟡 | tenant columns — verify editable |

## F. Channels & connection

| Feature | Design | Status | Build |
|---|---|---|---|
| WhatsApp link (QR + pairing code + expiry) | whatsapp/onboarding | ✅ | baileys worker + session-store (done) |
| Re-link / disconnect | whatsapp | ✅ | done |
| **SMS channel** (dedicated number, inbound read + AI reply) | sms/settings | ❌ | **Largest build.** SMS provider (Twilio/OVH), provisioned number, inbound webhook→api→inbound queue (reuse agent_runner), outbound SMS send path, `channel` on conversations/messages, number provisioning + status. France A2P constraints (see DESIGN_GAPS notes): must be a +33 9 39 03 technical number, quiet-hours/Sunday send-window handling. |

## G. Account / data / i18n

| Feature | Design | Status | Build |
|---|---|---|---|
| Auth (Google / email) | login | 🟡 | verify auth provider (Cognito?) wired for both |
| Onboarding wizard (studio + connect) | onboarding | 🟡 | first-run flow; persist studio; hand to WA link |
| App language (real i18n) | applang | ❌ | i18n framework in app (strings not externalized); backend stores `ui_language` pref |
| Data retention ("keep for N months") | privacy | ❌ | retention job (extend booking_sweeper or new) purging old messages |
| Export my data | privacy | ❌ | api export endpoint (GDPR) → file |
| Delete everything | privacy | ❌ | api hard-delete endpoint (GDPR) |

---

## Sequencing (revised after Wave 0)

**Wave 0 — DONE.** Schema verified. Config screens are backed; real backend
scope is narrower than feared.

**Track A — UI-parity NOW (backends already exist, run in parallel):**
inbox, conversation (default/flow-bar), customer, calendar, newBooking,
services, serviceEdit, hours, flow, behavior, rules, address, settings,
whatsapp, login, onboarding. These agents can start immediately against
their reference screenshots — the only rule is they must *use* the existing
columns (e.g. `ai_personality`, `completed_steps`) rather than fake data.
Remaining verifications: `flow_steps.sort_order` (reorder), api PATCH
endpoints exist for each config screen, message-status source.

**Track B — backend builds (UI parity for these waits on the build):**
- **B1 messaging extras (unblocks the #1 miss + attach):**
  Edit/Delete wiring (schema ✅, fast) → `messages.status` column + worker
  `messages.update` subscription (✓/✓✓) → `messages.reaction` + worker
  `sendReaction` + `react` envelope → `quoted_wa_message_id` (reply) →
  forward path → `kind='location'` → missed-call events. Then build the
  msgMenu sheet + attach menu UI.
- **B2 SMS channel (own epic):** provider (Twilio/OVH) + provisioned
  +33 9 39 03 number + inbound webhook→inbound queue (reuse agent_runner) +
  outbound send + `channel` on conversations/messages + France send-window
  (Sunday/quiet-hours/A2P). Then sms + channel-glyph UI.
- **B3 GDPR + i18n:** retention job, export + delete endpoints; app-side
  i18n framework (backend `app_locale` already ✅).

A UI-parity agent for a Track-B feature runs **only after** its build lands.
Track A is the bulk of the visual work and starts first.

---

## Track A findings — API/schema gaps to fold into Track B

Surfaced by the 9 parity agents while refusing to fabricate (each is a small
API/schema addition that unlocks a real design detail):

| Gap | Surfaced by | Unlocks | Fix |
|---|---|---|---|
| `customers` has no created-at | Customer | "client since mars 2023" meta | add `created_at` to `/customers/{id}` response |
| no per-customer locale | Customer | "FR ·" prefix on customer/conversation | expose customer/conversation `active_language` |
| `CustomerBooking` has no price | Customer | history "70 €" | add service price to the booking history query |
| `/conversations` summary lacks `phone_number` | Inbox | new-chat default-contact number | add phone to conversation summary |
| `/conversations` + `/customers?search` lack `tags` | Inbox | REGULAR badge, row tags | include `customers.tags` in both payloads |
| `availability_exceptions` has no name column | Hours | exception card title ("Congés d'été") | add `name` column + migration |
| `ServiceCreateInput` has no `active` field | Services | create-inactive service | add `active` to create input |
| `messages` has no delivery `status` | Conversation | ✓/✓✓ per-message ticks | (already in B1) status column + worker updates |
| retention "keep N months" display-only | Privacy | working retention | retention purge job (B3) |

**Good news from Track A:** export/delete already call real GDPR endpoints
(B3 is mostly the retention job); `ai_personality`, `app_locale`, booking
rules, `services.labels/buffer`, availability, `flow_steps`, `customers.
tags/notes/blocked`, and `conversations.completed_steps` are all confirmed
wired against real columns by the agents. The config screens are DONE.
