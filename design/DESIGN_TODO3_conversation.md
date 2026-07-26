# DESIGN_TODO3 — Conversation screen (Track A parity pass)

Branch: `worktree-agent-a4c8a229187f429c9`
Owned files: `app/src/screens/ConversationScreen.tsx`,
`app/src/components/ApprovalCard.tsx`, `app/src/components/FlowProgress.tsx`,
plus a new component I created: `app/src/components/MessageActionsSheet.tsx`.
Reference: `conversation-01-default-approval.jpg`, `conversation-02-msgmenu.jpg`,
`conversation-03-attach.jpg`.

## Done

- [x] **THE #1 MISS — removed invented inline Edit/Delete.** The bubbles no
      longer draw inline `Edit` / `Delete` text, and the old inline edit-mode
      TextInput is gone. Bubbles are `Pressable`; long-press opens the sheet.
- [x] **Message-actions bottom sheet (conversation-02).** New
      `MessageActionsSheet`: grabber, reaction row (❤️👍😊🙏✅😮), a
      Reply/Forward/Copy row, then Edit, Delete, Cancel. Sheet chrome matches
      the design (s2 panel, 22px top radius, line2 top border, 46px reaction
      circles, s1 quick-action tiles with CSS-drawn reply/forward/copy glyphs,
      left-aligned Edit/Delete rows, centered Cancel). Slides up via `SheetUp`.
- [x] **Edit — real.** Sheet's Edit opens a second slide-up edit sheet
      (design `editOpen`): uppercase title, textarea prefilled, Cancel/Save.
      Save calls the real `editMessage` (outbound edit envelope). Gated on
      own + text + `wa_message_id` + not deleted.
- [x] **Delete — real.** Sheet's Delete calls the real `deleteMessage`
      (outbound delete envelope). Same gating as Edit.
- [x] **Copy — real.** Clipboard via `expo-clipboard` (`setStringAsync`).
      Shown whenever the message has text content.
- [x] **Date dividers.** Centered day pills (`Today` / `Yesterday` /
      weekday / `DD-MM`) before the first message of each calendar day;
      suppressed while searching (matches design `m.showDay`).
- [x] **Status banner button fix.** `Take over` shows only in `auto`,
      `Resume AI` only in `manual`; while `paused/awaiting approval` the banner
      carries no button (design `showTakeOver:auto`, `showResume:manual`). The
      app previously showed `Resume AI` on paused — that was wrong.
- [x] **Composer placeholder.** Now `Message… (typing takes over)` (was
      `Type a message...`), matching design `L.type_ph`.
- [x] Flow-progress bar, AI-paused banner label, POSÉ AI label, bubble
      typography, ✓✓ ticks, channel pill, typing indicator — verified already
      matching the design; left intact.

## Track B — rendered/structured but backend-gated (no-ops, clearly marked)

- [ ] **Reaction row** (❤️👍😊🙏✅😮): rendered to match conversation-02 but
      `onPress` currently just closes the sheet. Needs `message_reactions`
      (or `messages.reaction`) + worker `sendReaction` + a `react` outbound
      envelope + inbound capture (BACKEND_GAP_LEDGER A). Slot the real
      `pick(emoji)` into each reaction button.
- [ ] **Reply / quote**: Reply tile rendered, currently a no-op (closes).
      Needs `quoted_wa_message_id` on messages + a reply-preview composer bar
      (design `replyPreviewOpen`) + quoted-block bubble rendering.
- [ ] **Forward**: tile rendered, no-op. Needs the forward path + a
      "Forward to" picker sheet (design `forwardOpen`).
- [ ] **Per-message ✓✓ status column**: kept the current visual behavior
      (derived from `wa_message_id`). Real sent/delivered/read needs a
      `messages.status` column + worker `messages.update` subscription.
- [ ] **Missed-call card (conversation-01)**: NOT rendered — there is no call
      data. `ConversationMessage.kind` has no `call`; call events are Track B
      (Baileys `call` events → `call_events` row). Render the card once that
      data exists.
- [ ] **Attach menu (conversation-03: Photo/Camera/Document/Location)**: NOT
      built per the brief (Track B media wiring). The composer `+` currently
      launches the working image picker directly (real, pre-existing). The
      full 4-icon attach sheet (blue Photo / sage Camera / amber Document /
      clay Location circles) should replace it when media wiring lands.

## Deliberate deviations

- **Edit + Delete gated to own confirmed messages.** The design shows Delete
  unconditionally and Edit conditionally. Our backend only supports
  edit/delete on our own WhatsApp-confirmed messages, so I gate BOTH on
  `own + text + wa_message_id + !deleted`. A customer/in-flight message's
  sheet therefore shows only reactions/Reply/Forward/Copy/Cancel. Faking a
  delete that the API rejects would be worse than omitting it.
- **Long-press (not tap) opens the sheet.** The brief allows "long-press/tap".
  Long-press avoids swallowing existing content taps (document open, audio
  play) that live inside the bubble.
- **Header subtitle stays `WhatsApp`** (design shows `WhatsApp · FR`). The
  per-conversation language is not in the `ConversationDetail` API, so the
  `· FR` suffix is omitted rather than fabricated. Wire it when the API
  surfaces conversation locale.
- **New file `MessageActionsSheet.tsx`.** Not in the original 3-file list, but
  uniquely owned by this area and keeps `ConversationScreen.tsx` small
  (per the repo's "small files" rule). Contains both the actions sheet and
  the edit sheet.

## Could not fully verify (needs consolidation emulator pass)

- Exact pixel spacing of the two bottom sheets vs. reference (built from the
  design HTML token values; not screenshotted on-device here).
- The reaction-row / quick-action glyph construction is approximate to the
  CSS-drawn icons; visually close but worth an eyeball at consolidation.

## Cleanup needed (my mistake)

- I accidentally ran `npm install` + `npx expo install expo-clipboard` in the
  **shared checkout** `/path/to/pose/app` before
  switching to this worktree, leaving `app/package.json` +
  `app/package-lock.json` modified there (expo-clipboard added). The worktree
  guard blocks me from reverting the shared checkout via git. Please run
  `git checkout -- app/package.json app/package-lock.json` in the shared
  checkout (the same dep is committed properly on this branch).
