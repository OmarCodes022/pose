# Design gaps — posé prototype vs. the app

Reconciliation of the app against the latest posé prototype
(`pose.dc.html`). This file records only the gaps that **need a backend
change or a not-yet-built feature** — the frontend-only gaps were closed
directly (see the commits on this branch). Each entry says what the
design shows and what work it needs.

Screens that already match the design closely (faithful ports, no
material gap): Login, Onboarding, Calendar (day/week/legend), Settings
home, Services, ServiceEdit, Hours, Flow editor, WhatsApp status, Data &
privacy, Rules, Address, SMS settings, App language, New booking, Booking
detail, and the AI-status/approval-card portion of Conversation.

Frontend-only gaps that were **implemented** on this branch (not backend
work, listed here only for completeness): inbox search + "Needs you"
filter/summary banner + per-row Approve badge; editable customer tags &
notes; selectable AI tone / message-length pickers with hint.

---

## 1. Conversation organization: pin / mute / archive

**Design.** The inbox rows are horizontally swipeable, revealing four
actions per row: **Pin/Unpin**, **Mute/Unmute**, **Mark read/unread**,
**Archive/Unarchive**. Pinned rows show a pin glyph and mute shows a
muted-bell glyph next to the timestamp. When any conversation is archived
an **Archived** filter chip appears alongside All/Unread/Needs-you, and
archiving fires a toast with **Undo**.

**App today.** `GET /conversations` returns no pin/mute/archive/read
state; the inbox rows are plain (no swipe, no pin/mute indicators, no
archived chip). Mark-read exists implicitly via unread_count only.

**Work needed.**
- DB: add `pinned_at`, `muted_at`, `archived_at` (nullable timestamps) to
  `conversations`; optional `manually_unread` boolean for mark-unread.
- API: `PATCH /conversations/{id}` accepting `{pinned, muted, archived,
  unread}`; include the new state in the list payload; sort pinned first
  and hide archived unless `?archived=true`.
- App: swipe-action row (pin/mute/mark/archive), pin & mute row glyphs,
  Archived filter chip, and a bottom toast with Undo (the design has a
  reusable toast, `toastOpen`).

## 2. New conversation ("start a chat")

**Design.** A sage FAB on the inbox opens a **New conversation** screen:
a search field, a **Contacts** list (each contact avatar + name +
sub-line, "Regular" badge for repeat clients), and a "Start a chat with
this number" affordance for a raw phone number. Picking a contact opens
their chat.

**App today.** No FAB and no new-chat screen. `searchCustomers()` exists,
but there is no way to open/create a conversation from a customer id or a
bare number — `ConversationScreen` requires a `conversationId`.

**Work needed.**
- API: an endpoint to resolve-or-create a conversation for a given
  customer id or phone number (e.g. `POST /conversations {phone|customer_id}`
  returning the conversation id), so the app can navigate into it.
- App: `NewChatScreen` (contacts picker over `searchCustomers`, plus a
  manual-number row) and the inbox FAB, wired into `InboxNavigator`.

## 3. SMS channel (second inbound channel)

**Design.** SMS is a first-class channel next to WhatsApp: Settings shows
an **Active** SMS line with a dedicated number; conversations that exist
on both channels show a **WhatsApp / SMS** switcher at the top of the
thread and a channel toggle on the composer; inbox rows carry a per-row
SMS badge (three dots) when a conversation is SMS. The SMS settings
screen mirrors the WhatsApp one (status ring, number, description).

**App today.** `SmsSettingsScreen` renders the design's static SMS panel,
but there is **no SMS backend** at all (noted in `CLAUDE.md` / ROADMAP).
All conversations are WhatsApp; the inbox hard-codes the WhatsApp badge;
`ConversationScreen` shows a fixed "WhatsApp" sub-line with no switcher.

**Work needed (large).**
- A whole inbound/outbound SMS transport (provider integration, webhook
  ingest, send path), a `channel` dimension on conversations/messages,
  provisioning of the dedicated number, and app plumbing (channel badges,
  the thread channel switcher, composer channel toggle). This is a major
  feature, not a single-pass reconciliation item.

## 4. Message-level interactions (reply-quote, forward, reactions, voice notes, attach sheet, location)

**Design.** Long-pressing a bubble opens a **message menu** bottom sheet:
an emoji **reaction** row, plus **Reply**, **Forward**, **Copy**, and
(own messages) **Edit** / **Delete**. Reply shows a quoted preview above
the composer and renders a quote block in the sent bubble; Forward opens
a **Forward to** target sheet; reactions render as a chip under the
bubble. The composer's **+** opens an **attach sheet** (Photo / Camera /
Document / Location), and holding the mic records a **voice note** with a
live waveform. Bubbles also render document cards, location map cards,
image lightbox, delivery **ticks**, an "edited" tag, a **Today** date
divider and an **unread** divider.

**App today.** The conversation already supports send, **edit**,
**delete**, inline image/audio/document rendering, and image attach via
the OS picker. It does **not** have: reactions, reply-quote, forward,
the attach bottom-sheet (camera/doc/location), in-app voice recording,
location/document *cards* (docs open in the OS handler), image lightbox,
delivery ticks, edited tag, or the today/unread dividers.

**Work needed.**
- Reactions: `message_reactions` storage + API + Baileys worker send/recv;
  app reaction row + chip.
- Reply-quote & Forward: a `reply_to_message_id` on messages and a
  forward send path through the worker; app quote UI + forward sheet.
- Voice notes / camera / document / location attach: media capture +
  upload of those types (image upload already exists) and worker send.
- Cosmetic-but-stateful bits (ticks, edited tag, today/unread dividers)
  need per-message delivery status + read cursors from the API.

Note: several of these (reactions, forward, location) are WhatsApp-client
conveniences whose product value for an AI-receptionist console is worth
confirming before building.

## 5. In-app localization (i18n) for EN / FR / ES / PT / RU

**Design.** A language selector switches **all** app chrome between
English, French, Spanish, Portuguese and Russian (the prototype ships a
full `L_*` table per language). This is distinct from the AI's own
conversation language and from the **App language** setting, which today
only records a preference.

**App today.** Every screen hard-codes the design's **English** `L`
strings inline. `AppLanguageScreen` persists `app_locale`, but nothing
re-renders in another language.

**Work needed (large, mostly frontend).**
- An i18n layer (message catalog per locale keyed like the design's `L`,
  a provider/hook, `{n}`/`{lang}` interpolation) and migration of every
  screen's inline `L` object to it, driven by `tenant.app_locale`.
- Translations for FR/ES/PT/RU already exist verbatim in the prototype
  (`L_FR`/`L_ES`/`L_PT`/`L_RU`) and can be lifted directly.

## 6. Minor divergences (no backend; low priority, left as-is)

- **Inbox AI control shape.** The design's inbox uses a compact AI pill
  in the header + a slim "paused" notice; the app keeps a larger AI
  kill-switch **card** in the inbox (functional, tested). Kept to avoid
  churning working code; the header-pill styling is the only difference.
- **Conversation thread chrome.** No "Today"/unread dividers, no typing
  indicator bubble, no per-message time/ticks row (the app shows time via
  the list only). Cosmetic; several need delivery/read state from the API
  (see §4).
