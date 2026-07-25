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
