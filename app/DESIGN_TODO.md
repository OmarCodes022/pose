# posé design reconciliation — master TODO (per-screen)

## calendar.md

# Design reconciliation — Calendar + Booking screens

Source of truth: `posé - AI Receptionist.html` (`screen==='calendar'`,
`screen==='newBooking'`, `bkOpen` sheet) + `tmp/design/pose.dc.html`.

The three screens + timeline were already a close 1:1 port. Remaining
drift was mostly corner radii and a couple of spacing/copy details.

## CalendarScreen
- [x] Day/Week toggle buttons: radius 8px (was `radius.sm` = 7px). Design `border-radius:8px`.
- [x] Verified: toggle container 11px, active bg `--tx` / active fg `#141310`, nav circles, Today pill, New-booking outline button, legend card + swatches all already match.

## DayTimeline
- [x] Hour grid spacing → 58px/hour (`PX_PER_MINUTE = 58/60`); design grid rows are `top:i*58`. Was 0.95 (57px/hr).
- [x] Verified: block colours per state (confirmed/awaiting/tentative/default), left-edge accents, dashed tentative, pulse dot, now-line dot+bar+label, hour labels all already match.
- Gap: `BookingSummary` has no service duration, so blocks show `service_name` only — design mock shows "Suédois · 60 min". Data gap, not faked.

## WeekTimeline
- [x] Time chips: radius 8px (was `radius.sm` = 7px). Design `border-radius:8px`.
- [x] Verified: row padding/radius, date cell, weekday/date type, chip dot, "Closed" italic, selected-row sage tint all match.

## NewBookingScreen
- [x] Field / input / note cards: radius 12px (was `radius.xl` = 14px). Design `border-radius:12px`.
- [x] Body padding → top 16 / horizontal 18 (was 18 all round). Design `padding:16px 18px`.
- [x] Service value now shows `name · <duration> min` (design "Massage suédois · 60 min"); `Service.duration_min` is available.
- [x] Verified: header, field bg/border, blue note dot + border, sage Create button (radius 13, padding 14) match.

## BookingDetailScreen (design `bkOpen` sheet, rendered as the app's full screen)
- [x] Status pill radius → 8px (was `radius.md` = 10px). Design `border-radius:8px`.
- [x] Primary / Secondary / Outline action buttons radius → 13px (was `radius.xl` = 14px). Design buttons are `border-radius:13px`.
- [x] Verified: uppercase "Booking" label, serif 22px name, service line, sage "when", action order Confirm → [Open chat | View contact] → Reschedule → Cancel all match.
- Note: app renders this as a pushed stack screen with a header (not the design's bottom sheet) and keeps a real `state_history` "History" list the design mock omits — both pre-existing functional wiring, left intact.
- Gap: `BookingDetail` has no duration, so the service line shows `service_name` only (design shows "Californien · 90 min").

## conversation.md

# DESIGN_TODO — Conversation screen

Reconciling `ConversationScreen`, `ApprovalCard`, `FlowProgress` with the
latest posé design (`screen==='conversation'` in `posé - AI Receptionist.html`).

## Header
- [x] Tinted-per-name circular avatar (37px, Spectral 14) instead of a fixed sage avatar — shared `Avatar` component.
- [x] Name 15.5px/700, sub 11.5px/t3 ("WhatsApp").
- [x] Right controls: search icon + 3-dot menu (drawn from primitives), replacing the text "Customer" button. Dots -> customer sheet.
- [x] Search icon toggles a client-side message filter (design `convSearchOpen`/`search_conv_ph`), filtering already-loaded messages.
- [ ] `convSub` in design is `WhatsApp · FR` (channel + language). App has no per-conversation language field -> show channel only. (gap: no language data)

## Flow progress
- [x] Chip radius 9 (was 11), matches design pill.

## AI status bar
- [x] Label uses the accent colour (sage/amber/blue) at 12.5px/600, not muted t2.
- [x] `manual` accent is **blue** (design), was clay.
- [x] Tinted background uses the sage/amber/blue -dim tokens.
- [x] `Take over` = s2 outline button (auto); `Resume AI` = filled sage button (manual/paused).
- [ ] Design shows no status button in `paused`; we keep Resume AI there to preserve the resume path. (deliberate deviation)

## Message bubbles
- [x] Author label moved ABOVE the bubble, uppercase 10px/700, letter-spacing .06em.
- [x] Timestamp row below each bubble (10px/t3), formatted from `sent_at`.
- [x] Delivery ticks on own messages: `wa_message_id` present -> ✓✓ (delivered), absent -> ✓ (sent). Colour t3.
- [x] Per-side bubble radius (20 20 7 20 own / 20 20 20 7 customer), padding 10x13 text / 4 image / 7x9 doc-audio.
- [x] max-width 83%.
- [ ] No read-receipt data -> ticks never turn sage ("read"). (gap: no read state)
- [ ] Design "Today"/day dividers and unread divider omitted — app has no reliable per-day grouping / unread-anchor data. (gap)
- [ ] Rich media the app has no data for (location cards, PDF thumbnail, reactions, reply quotes, context pills, call rows) not rendered. (gap: out of scope / no data)

## Composer
- [x] Bar background s2 (was s0); padding 8/12/12; column gap 7.
- [x] Channel indicator pill (sage dot + "WhatsApp", sage-dim) above the input row.
- [x] Attach `+` button 38px round on s1; input pill radius 20; circular `→` send button (sage), enabled only with text.
- [ ] Design's empty-state mic / voice-note recording button omitted — app has no audio recording backend. (gap)

## Approval card
- [x] Customer-says block ("<name> wrote" + quoted message) above the draft — fed the last customer message from the screen.
- [x] Card body padding 14x15; box/button radii 12; propose/regen inputs radius 10.
- [x] Subtle drop shadow on the card.
- [ ] Design header meta pill ("Suédois · 15:00", the booking service+time) omitted — the draft payload carries no service/time. (gap: no data)

## customer.md

# DESIGN_TODO — Customer sheet screen

Reconciling `CustomerSheetScreen.tsx` + `BookingHistoryList.tsx` against the
latest posé design (`screen==='customer'`, template `pose.dc.html` lines
896-960; state builder lines 1856-1870).

## Header / profile
- [x] Header back button: `line-height:0; padding-bottom:3px` (design), size 27px sage. Title 17px/700.
- [x] Profile block padding `22px 18px 4px`, centered. Avatar 82x82 round, Spectral 32/500.
- [x] Name Spectral 25/500 `margin-top:12`.
- [x] Add **role line** under name: 12.5px t3 `margin-top:2` (design `cust.role`). GAP: no `role` field in API — render `vip_note` short line if present, else omit.
- [x] Phone: mono 13.5px t2 `margin-top:8`.
- [x] Add **meta line**: 12px t3 `margin-top:5` (design `lang · client since <date>`). GAP: no `lang`/`since` in API — omit (see gaps).

## Blocked note
- [x] margin `14px 18px 0` (was `18`), radius 13, bg rgba(229,143,130,.12), border rgba(229,143,130,.3), dot 8px danger, text 12.5px t2 line-height 1.45.

## Action row
- [x] padding `18px 18px 4px`, gap 9, buttons padding `13px 0`, radius 14, bg s1 border line. Icons + labels per design (Call sage, Chat blue, Block danger/t2).

## Stat tiles
- [x] padding `14px 18px 4px`, gap 8, radius 13. Value Spectral 22/500 (total tx, done sage, no danger, cancel t2). Label 10/700 `.03em` uppercase t3.

## Tags (was static; design is EDITABLE)
- [x] Always render section (design always shows it, with add input).
- [x] Chip: clay text/bg, border rgba(221,165,136,.25), padding `6px 8px 6px 11px`, radius 9, with **✕ remove button** (clay, opacity .7). Wire to `updateCustomer({ tags })`.
- [x] Add-tag input: dashed line2 border, field bg, radius 9, `+` button 22x22 radius 7 clay-dim. Wire to `updateCustomer({ tags })`. Placeholder "Add tag".

## Notes (was static Text; design is EDITABLE textarea)
- [x] Always render section. TextInput multiline, min-height 74, field bg, border line2, radius 13, 13.5px t2, placeholder "Add a private note…". Wire to `updateCustomer({ notes })` on blur.

## VIP note
- [x] Design's customer screen has NO explicit VIP element, but API has `vip_note` and briefing asks to match it. Render it (when present) in the design's `role` slot under the name.

## History list (BookingHistoryList)
- [x] Row padding `12px 14px`, radius 13, bg s1 border line, gap 12.
- [x] Left: svc 14/600 tx, date 12px t3 `margin-top:1`.
- [x] Right column (`text-align:right`): price 13/600 t2 **then** status pill below (`margin-top:3`). Pill radius 6, padding `2px 7px`, 10/700 `.03em` uppercase.
- [x] Status color map matches design `stC` (completed=sage, upcoming=amber, noshow=danger, cancelled=t3).
- [x] Empty-state italic t3.

## Gaps (data the API does not provide — not faked)
- **role** (`Régulier · Paris 11e`): no equivalent field. Using `vip_note` in that slot when present; otherwise omitted.
- **meta line** (`FR · client since mars 2023`): no `lang`/`since` fields on `CustomerDetail`. Omitted.
- **booking price** (`70 €`): `CustomerBooking` has no price/amount field. Right column renders the status pill only; price omitted. Layout kept design-accurate so price can drop in later.
</content>

## inbox.md

# Inbox screen — design reconciliation TODO

Design source: `posé - AI Receptionist.html` (`screen==='inbox'`) /
`pose.dc.html` lines 93-194. Reference: `design/design-inbox.jpg`.

## Shared primitives (new, in `app/src/components/`)
- [x] `Avatar` — circular initials avatar, tint derived from name, optional status dot.
- [x] `Badge` — count/label pill (unread count, mutable bg/fg).
- [x] `Glyphs` — `WhatsAppGlyph`, `SmsGlyph`, `SearchGlyph`, `MessageGlyph`.
- [x] `AiPill` — compact "AI on" / "AI paused" header pill (dot + pulsing ring frame).
- [x] `ApprovalBanner` — amber "{n} awaiting your approval" banner with count square + chevron.
- [x] `Fab` — sage circular floating action button.

## Inbox screen differences (app was ported from an older design)
- [x] Kill switch moved: the old full-width `KillSwitchCard` is gone. AI on/off
      is now the compact `AiPill` in the header top-right (next to the avatar).
- [x] Header: eyebrow (business name, uppercase) + serif "Inbox" title on the
      left; `AiPill` + round settings avatar on the right.
- [x] Search field ("Search conversations") with magnifier icon + clear (✕),
      filters conversations by name/preview. (App had no search.)
- [x] When AI is paused: amber notice banner "You are answering every chat
      yourself" + "Resume ›" (toggles AI back on). Only shown when not searching.
- [x] "{n} awaiting your approval" amber banner (count square + chevron), toggles
      a Needs-you filter. Only shown when not searching and count > 0.
- [x] Per-row "Approve" pill (amber, uppercase) on rows awaiting approval, before
      the unread count; amber left edge on those rows.
- [x] Filter chips: All / Unread (kept). Active chip = solid `--tx` bg / `--bg` fg.
- [x] Conversation row: 47px tinted `Avatar` + status dot, name, channel glyph +
      timestamp, preview, Approve pill / unread `Badge`.
- [x] Sage `Fab` bottom-right (new-chat entry point).
- [x] WhatsApp offline banner (kept, already matched).

## Data gaps (rendered from closest available data, noted here)
- `needsYou` (awaiting-your-approval) has no dedicated API field. Mapped to
  `ai_status === 'paused'` (AI paused on that conversation = owner action
  pending). Powers the approval banner, the per-row Approve pill and the
  Needs filter.
- Design has per-row swipe actions (pin / mute / mark / archive), pinned/muted
  glyphs, and an "Archived · n" chip. No backend for any of these — omitted.
- Multi-channel: all conversations are WhatsApp today, so only the WhatsApp
  channel glyph renders (SmsGlyph primitive built for future SMS channel).

## FAB target (DO NOT build here)
- The `Fab` opens a "New conversation" screen whose backend lives on a separate
  branch. `onPress` is a no-op placeholder until that lands.

## services.md

# Design reconciliation — Services / ServiceEdit / Hours / Flow

Diffs found against the latest posé design (`posé - AI Receptionist.html`,
screens `services` / `serviceEdit` / `hours` / `flow`). The app was already
a faithful port; remaining gaps are radii, spacing, and exception copy.

## ServicesScreen
- [x] Avatar tile radius is 14 (`radius.xl`); design specifies `13px`.
- [x] "Add service" button radius is 11 (`radius.lg`); design specifies `13px`.

## ServiceEditScreen
- [x] Active-toggle card radius is 14 (`radius.xl`); design specifies `13px`.
- [x] Save button radius is 14 (`radius.xl`); design specifies `13px`.
- [x] Description + AI-notes boxes miss the design's `line-height:1.4`.
- Gap (noted, not faked): design decorates the label with a static clay
  `FR` badge. The app is multi-language (SPEC.md 10.5) with an editable
  per-row language code field, which supersedes the single static badge.

## HoursScreen
- [x] Weekday label `padding-top` is 6; design specifies `4px`.
- [x] Exception card radius is 14 (`radius.xl`); design specifies `13px`.
- [x] "Add exception" dashed button radius is 14; design specifies `13px`.
- [x] Exceptions render raw ISO (`2026-12-25 – 2026-12-25`); design shows a
      friendly range (`25 Dec 2026`). Format the dates.
- Gap (noted, not faked): design shows a human title (e.g. "Conges d'ete")
  above the date range. The availability API has no name field on an
  exception, so the formatted date range is the primary line.

## FlowEditorScreen
- [x] "Add a step" dashed button radius is 14; design specifies `13px`.
- Step card radius already matches design (`14px`). No change.

## settings.md

# Design reconciliation — Settings + sub-screens

Design source: `posé - AI Receptionist.html` (screen keys `settings`,
`behavior`, `applang`, `rules`, `address`, `privacy`, `sms`).

## Settings home (`SettingsScreen.tsx`)
- [x] Verified home matches latest design pixel-for-pixel (eyebrow + serif
  title, profile card, app-language row, kill-switch card, "Your studio"
  and "Connection & data" grouped rows with the exact CSS-drawn icons,
  chevrons, dividers at 62px, sign-out). No change needed.
- GAP (kept honest): design home SMS row shows a blue "Active" status dot;
  the app has no SMS backend, so the row keeps its neutral sub-label
  ("Dedicated line & session") instead of faking an active channel.

## AI & languages (`TenantSettingsScreen.tsx` — `behavior`)
- [x] Tone was a read-only value row; design is a 3-chip segmented picker
  (Warm / Neutral / Direct), active = sage-dim bg + sage border + sage text.
  Now interactive and persists `ai_personality.tone`.
- [x] Message length was a read-only value row; design is a 3-chip picker
  (Short / Medium / Detailed) + a hint line that changes per selection.
  Now interactive, persists `ai_personality.length`, hint wired.
- [x] Personality block structure matches design (13/15/14 padding, 14px/500
  labels with 10px gap, hint 11.5px t3).
- [x] Languages list + Default badge already matched — unchanged.

## App language (`AppLanguageScreen.tsx` — `applang`)
- [x] Selected row now gets the sage-dim background highlight (design `rowBg`).
- [x] Sub-copy, checkmark colour, row padding already matched.

## Booking rules (`RulesScreen.tsx` — `rules`)
- [x] "If you don't answer in time" segmented control now uses the shared
  `SegmentedControl` (track variant), matching design radii/colours.
- Editable number/quiet-hours inputs are an app enhancement over the static
  prototype (preserved wiring per briefing); styled to match field tokens.

## Address & access (`AddressScreen.tsx` — `address`)
- [x] Field radius corrected to 12px, share card padding to 14/15 per design.
- Fields are editable (preserved wiring) vs the prototype's static display.

## Data & privacy (`DataPrivacyScreen.tsx` — `privacy`)
- [x] EU/RGPD note, retention row, export/delete already match design.
- Type-to-confirm delete flow preserved (briefing calls it out) — a
  functional expansion of the prototype's single "Delete everything" row.

## SMS (`SmsSettingsScreen.tsx` — `sms`)
- [x] Design shows an "Active" dedicated-line state; app has no SMS backend,
  so it renders the honest "Not connected yet" state with the same blue
  icon/serif headline/note layout. Gap noted, not faked.

## Shared
- [x] New `components/SegmentedControl.tsx` (chip + track variants) used by
  the behavior and rules screens.
</content>
</invoke>

## whatsapp.md

# DESIGN_TODO — WhatsApp status, Onboarding, Login

Reconciling `WhatsAppStatusScreen`, `OnboardingScreen`, `LoginScreen`
against the latest posé design (`posé - AI Receptionist.html`,
`screen==='whatsapp' | 'onboarding' | 'login'`).

## Onboarding (`OnboardingScreen.tsx`)
- [x] Replace the comma-separated "Languages you speak" text input +
      "Default language" text field + "Timezone" text field with the
      design's **language chip picker** (`onbLangChips`): wrap of
      toggleable chips, selected = sage-dim / sage / sage border,
      unselected = s1 / t2 / line2, the first selected chip carries a
      "Default" tag.
- [x] Field label spec: 11px / 700 / .05em uppercase / t3, margin-bottom
      7 (name) / 9 (languages).
- [x] Inputs: radius 12, padding 13x14, font 14.5 (was radius 14).
- [x] Field group gap 20 (was 14).
- [x] Languages help line (`onb_langs_help`) under the chips: 12 / t3 /
      line-height 1.45.
- [x] Continue button now **full-width** (padding 15, radius 14, sage,
      font 15 / 700) at the bottom, not the half-width footer button.
- [x] Kicker / title / sub already matched — left as-is.
- Gap (deferred, noted): design step0 has a top-right ✕ skip and a
      2nd WhatsApp-connect step. The real app's onboarding is the tenant
      gate (RootNavigator swaps to the app on success, WA linking lives
      in Settings), so there is nowhere to skip to and no step 2 here —
      brand + progress dots kept, ✕ omitted.
- Gap (deferred, noted): design step0 collects no timezone. Backend
      `createTenant` requires one, so timezone is derived from the device
      (`Intl…resolvedOptions().timeZone`, fallback Europe/Paris) instead
      of a visible field. `default_language` = first selected chip.

## Login (`LoginScreen.tsx`)
- [x] Verified against `screen==='login'`: container padding, brand dot
      + glow, serif welcome 33 / sub 14.5, white Google button (padded
      15, radius 14, gap 11) + outline email button + terms line all
      already match. No visual changes required.
- [x] Added a render test (copy + both actions present).

## WhatsApp status (`WhatsAppStatusScreen.tsx`) — restyle only, logic frozen
- [x] Header back chevron 27px (was 30), title spec unchanged.
- [x] Linked check mark 32px (was 34) to match design.
- [x] Pairing code: mono 30px / letter-spacing 4.2 (was 32 / 4) to match
      `screen==='whatsapp'` code card.
- [x] Reply-only card padding 14x15 (was 15) — matches design.
- [x] Buttons: radius 13 to match the design's WA button radius.
- Preserved: all exported constants/functions
      (`PAIRING_CODE_TTL_SECONDS`, `CONNECTING_TIMEOUT_SECONDS`,
      `friendlyLinkError`, `ConnectingView`), server-time countdown,
      no-auto-relaunch, "Use a different number", back nav, and every
      existing test's copy. The design's "Simulate a disconnection"
      demo control and its input-less linked view are demo-only; the
      real re-link input stays (functional requirement).
</content>

