# posé Redesign — Roadmap & Feature Status

Tracks the state of the posé redesign (branch `feat/pose-redesign`, PR #108)
against the design prototype, and the work remaining to reach full parity.

Legend: ✅ done · ⚠️ partial (backend exists, UI missing) · 🟡 cosmetic/static · ❌ no backend / not functional

Verified against code, not memory. App: `tsc --noEmit` clean, 277 tests pass (47 suites).

---

## Feature status

### ✅ Fully working (real backend, wired end-to-end)
- **Inbox** — conversation list, All/Unread filter, AI kill switch, WhatsApp-offline banner.
- **Conversation** — take over / resume AI, send message, attach image, edit & delete message, image/audio/document rendering, and the draft **ApprovalCard** (approve / reject / propose / regenerate / send).
- **Customer sheet** — Call (`tel:`), Open chat, Block/Unblock, booking stats, past-visit history.
- **Calendar / Day-Week / New booking / Booking detail** — fetch, create, Confirm, Reschedule, Cancel, Open chat, View contact.
- **Services / Service edit / Hours / Flow editor** — full CRUD, reorder, enable/disable.
- **Settings / Data & Privacy** — navigation, kill switch, live WhatsApp status, export (share sheet), delete-everything (type-to-confirm), sign out.
- **WhatsApp relink** (from PR #107), **Onboarding**, **Login** (Google).
- **App language** (saves `app_locale`), **Booking rules**, **Address** — save to real tenant fields.

### ⚠️ Present but display-only (backend exists, edit UI missing)
- **Customer tags** — rendered as chips, cannot add/remove in-app. `updateCustomer` supports `tags`.
- **Customer private notes** — shown, not editable. `updateCustomer` supports `notes`.
- **AI tone & message length** — shown read-only; no picker. Only *tutoiement* and *emoji* toggles save. `ai_personality` supports both.

### 🟡 Cosmetic / static (no backend behind them)
- **Data & Privacy → "Keep conversations for: 12 months"** — hardcoded; no retention field or enforcement.
- **Settings profile subtitle "Massage therapist · Paris"** — static fallback; no role/city field (uses `owner_name` if set).

### ❌ Not functional / no backend
- **SMS** — whole screen + channel. No backend (needs a provider such as Twilio). Shown honestly as *not connected*. Consequently the Inbox per-row **SMS badge** and Conversation **WhatsApp/SMS channel tabs** are absent — the app is WhatsApp-only.
- **App language changing the UI** — the screen saves `app_locale`, but there is **no i18n layer** (all copy is hardcoded English), so the choice persists but nothing translates.
- **Inbox "needs approval" card / "needs" filter** — not built; the conversation-list API returns no per-conversation needs-approval flag. (The approval flow itself works inside a conversation.)

---

## Roadmap (prioritized)

### P1 — Quick wins (backend already exists, UI only)
- [ ] **Editable customer tags** — add/remove chip UI in `CustomerSheetScreen`, wired to `updateCustomer({ tags })`.
- [ ] **Editable customer notes** — inline editor wired to `updateCustomer({ notes })`.
- [ ] **AI tone & message-length pickers** — segmented/option UI in `TenantSettingsScreen`, wired to `updateTenantSettings({ ai_personality })`.

### P2 — Small backend + UI
- [ ] **Inbox "needs approval" summary card + filter** — add a per-conversation `needs_approval`/`pending_draft` flag to the conversation-list endpoint, then surface the amber card + filter as in the design.
- [ ] **Business profile role/city** — add tenant field(s) (`profile_role` or `owner_role` + city) so the Settings subtitle is real instead of a fallback string.

### P3 — Medium features
- [ ] **Conversation retention** — add a tenant retention setting + a lifecycle sweep that actually deletes old conversations; make the Data & Privacy row editable.
- [ ] **i18n layer** — introduce a translation system (keys + locale bundles) so `app_locale` actually switches the UI language across every screen (currently English-only). The design ships EN/FR/ES/PT/RU copy in the prototype's `L_*` blocks to seed this.

### P4 — Large feature (new channel)
- [ ] **SMS channel** — end-to-end: a phone-number provider (e.g. Twilio) with inbound webhook → API → agent, outbound routing, number provisioning, and a real SMS session model. Then re-enable the Inbox SMS badge and the Conversation channel tabs, and make the SMS settings screen show live state. Requires provider credentials.

---

## Backend changes already made for this redesign
- `db/migrations/0009_tenant_address.sql` — `business_address`, `access_info`, `share_address_on_confirm`.
- `services/api/src/api/tenant_routes.py` — expose the address fields in GET/PATCH `/tenant`.
- `services/api/src/api/booking_routes.py` — allow provider to set booking state `confirmed` (was cancel-only), backing the Booking detail **Confirm** action.
