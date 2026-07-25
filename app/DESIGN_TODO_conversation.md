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
