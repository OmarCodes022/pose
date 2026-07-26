# DESIGN_TODO3 — Inbox + New-conversation (Track A)

Reference screenshots matched:
- `reference/inbox-01-default.jpg`
- `reference/inbox-02-unread.jpg`
- `reference/inbox-03-search.jpg`
- `reference/inbox-04-approval-filter.jpg`
- `reference/newchat-01-default.jpg`

Design source: `pose.dc.latest.html` (`screen==='inbox'` + `screen==='newchat'`).

## Inbox (`app/src/screens/InboxScreen.tsx`)
Already at parity from the prior pass; verified against fresh screenshots.

- [x] Header: STUDIO name eyebrow (11px/700/1.76 letter-spacing/uppercase/t3)
      + serif "Inbox" (Spectral 500, 31px) + AI-on pill (sage dot + ring
      pulse) + 42px clay avatar. Matches `inbox-01`.
- [x] Search field (field bg, line2 border, radius 13, magnifier glyph,
      clear ✕ when non-empty). Matches `inbox-03` (focused state).
- [x] Approval banner acts as a **filter toggle**: amber count square +
      "{n} awaiting your approval", chevron `›` flips to `✓` and the banner
      gains the active amber tint when the needs-filter is on; tapping shows
      only pending-approval conversations. Matches `inbox-04`.
      (Component: `app/src/components/ApprovalBanner.tsx`.)
- [x] All / Unread segmented chips (active = ink fill, radius 11). Matches
      `inbox-02` (Unread selected filters the list).
- [x] Conversation rows: 47px tinted avatar + 14px presence dot (AI-status
      colour, 2.5px s0 ring), name (15.5/600), preview (13.5/t2), WhatsApp
      channel glyph, time (tx/700 when unread else t3/500), amber APPROVE
      chip on needs-you rows + amber 3px left edge, sage unread count pill.
- [x] Compose FAB (54px sage disc, message glyph) — **now wired** to the new
      New-conversation screen (was a no-op).
- [x] Empty / search-empty / loading / error states retained.

## New conversation (`app/src/screens/NewChatScreen.tsx`) — BUILT
Did not exist before; built and wired into the Inbox stack
(`InboxNavigator` + `InboxStackParamList.NewChat`), reachable from the FAB.

- [x] Sticky header: back chevron `‹` (sage, 27px) + "New conversation"
      (17px/700) + "Name or phone number" search field. Matches `newchat-01`.
- [x] CONTACTS eyebrow (11px/700/1.43 letter-spacing/uppercase/t3).
- [x] Contact rows: 42px tinted avatar (Spectral initials) + name (15/600)
      + phone / "No number on file" subline, bottom hairline divider.
- [x] `search_none` ("No matches") empty state + search loading spinner.

### Data wiring (real backend, no fabrication)
- Default list (no query): real `GET /conversations` — the people you already
  have chats with; tapping opens the existing `Conversation`.
- Typed query: real `GET /customers?search=` (name+phone), which
  `services/api/customer_routes.py` documents as *the* new-conversation
  lookup; tapping opens that customer's `CustomerSheet` (its "Open chat"
  action is the real start-chat path). Phone shown when present.

## Deliberate deviations / backend gaps (left as TODO, not faked)
- [ ] **REGULAR badge** (design `newchat` clay chip): needs `customers.tags`.
      Neither the conversation summary nor the `/customers?search` payload
      returns tags, so there is no honest signal — badge omitted. To restore:
      add `tags` to the customer-search response (or the conversation
      summary) and render the clay chip when a "regular"/"régulier" tag hits.
- [ ] **Phone on default contacts**: the `/conversations` summary carries no
      phone, so default rows show "No number on file". Add `phone_number` to
      the conversation summary to show the real number there too.
- [ ] **Inbox swipe actions** (pin / mute / mark-unread / archive) exist in
      the design's horizontal-scroll row but are backend-gated (no columns)
      and absent from the reference screenshots (my spec) — not built.
      Track B / a schema pass owns these.

## Verification
- `npx tsc --noEmit` clean.
- `npm test` for `InboxScreen` (13) + `NewChatScreen` (3) green.
- `eslint` on all touched files: no new errors.
- Emulator screenshot verification deferred to consolidation.

### Test harness note (for future agents)
Under `jest-expo` + RNTL 14, `screen` binds only after the render microtask
flushes: you must `await render(...)` and read `screen` inside
`waitFor`/`findBy`. A synchronous `screen.getByText` right after `render`
throws "render function has not been called". See `NewChatScreen.test.tsx`.
