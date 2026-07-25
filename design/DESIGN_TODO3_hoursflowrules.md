# DESIGN_TODO3 — Track A: Availability + Conversation flow + Booking rules

Parity pass against fresh reference screenshots:
- `reference/hours-01-default.jpg`  → `app/src/screens/HoursScreen.tsx`
- `reference/flow-01-default.jpg`   → `app/src/screens/FlowEditorScreen.tsx`
- `reference/rules-01-default.jpg`  → `app/src/screens/RulesScreen.tsx`

Source of truth for exact tokens: `pose.dc.latest.html` (`isHours` L666,
`isFlow` L742, `isRules` L974; `:root` token block). Backend columns per
`BACKEND_GAP_LEDGER.md` Wave 0.

Verified: `npx tsc --noEmit` clean · `npm test` green (60 suites / 331
tests, incl. the 13 for these three screens) · `npx eslint` on all six
files reports zero errors.

---

## Availability (hours)

- [x] WEEKLY HOURS section label — 11px/700, uppercase, letter-spacing
      .13em (1.43px), `--t3`, padding `16 18 6`.
- [x] Day rows — 88px label (`13.5/600/--t2`, padding-top 4), interval
      pills (`13/600/--tx`, bg `--s2`, border `--line2`, radius 9,
      padding `6 11`), `flex-start` align, gap 12, `12 0` padding,
      bottom border `--line`.
- [x] "Closed" — `13px`, italic, `--t3`, padding `4 0` (Sunday and any
      day with no rule). Uses Spectral italic (Hanken has no italic face
      loaded; RN ignores `fontStyle` on custom fonts).
- [x] EXCEPTIONS section label — same style, padding `20 18 6`.
- [x] Exception card — `13 15` padding, radius 13, bg `--s1`, border
      `--line`; title `14/600/--tx`, sub `12.5/--t3` +1; CLOSED badge
      `10.5/700`, uppercase, `--danger` on `rgba(229,143,130,.13)`,
      `4 9`/radius 8. `modified` kind → amber "Modified" badge (honest;
      the reference only contains closed exceptions).
- [x] "+ Exceptions" dashed button — full width, `1.5px dashed --line2`,
      radius 13, `--t2`, `13.5/600`.
- [x] **REMOVED invented surface** (mandate rule 2): the per-day inline
      time `TextInput`s + "Add" button + per-pill "Remove", and the
      always-visible exception add form with date inputs + Kind chips +
      "Remove" on each card. None appear in the reference.
- [x] Create path retained: tapping "+ Exceptions" reveals a themed inline
      form (default state stays collapsed → pixel-matches the screenshot)
      that POSTs a real `availability_exceptions` row.

### Deliberate deviations / could-not-fully-verify (hours)
- Exception **title is the date range**, not a holiday name. The design
  mock shows names ("Congés d'été"); `availability_exceptions` has no
  name/label column (verified in `app/src/api/availability.ts` — only
  `date_from/date_to/kind/intervals`). Per mandate rule 3 (never
  fabricate) the honest title is the range, with the inclusive span as the
  subtitle. TODO for backend: add an exception `label` column to reach
  full visual parity.
- **Weekly-hours editing + exception delete were removed** with the
  invented inline controls. The reference default state has no such
  affordances; editing a day's hours / deleting an exception belongs on a
  detail editor not present in these screenshots. `createRule/updateRule/
  deleteRule/updateException/deleteException` remain in the API layer for a
  future editor. TODO: dedicated edit surface.

---

## Conversation flow

- [x] Step card — `13 14` padding, radius 14 (`radius.xl`), bg `--s1`,
      border `--line`, opacity .5 when disabled; row align center, gap 12.
- [x] Drag handle — three `13×2` bars, radius 1, `--t3`, gap 3.
- [x] Number badge — `25×25` circle, bg `--s2`, border `--line2`,
      Spectral `12.5/600/--t2`.
- [x] Title `14.5/600/--tx` + REQUIRED/OPTIONAL tag `9.5/700`, uppercase,
      letter-spacing .05em (0.48px), color `--clay` (required) / `--t3`
      (optional). Goal subtitle `12/--t3` +2.
- [x] Enable toggle — `42×25`, radius 13, padding 2.5, knob `20×20` white,
      track `--sage` on / `--s3` off (reuses `AnimatedToggle`). Writes
      `flow_steps.enabled`.
- [x] Ordering by `flow_steps.order` (already exposed by the API — this is
      the reorder `sort_order` the ledger asked to verify).
- [x] "+ Add a step" dashed button — full width, `1.5px dashed --line2`,
      radius 13, `--sage`, `14/600`.
- [x] **REMOVED invented surface** (mandate rule 2): the per-row
      "Move up / Move down / Edit" text-button strip and the expandable
      inline edit panel (goal / instructions-lang / instructions /
      required / Save). None appear in the reference; the only interactive
      control on a flow row in the design is the enable toggle.
- [x] Create path retained: tapping "+ Add a step" reveals a themed inline
      form (collapsed by default → matches the screenshot) that POSTs a
      real `flow_step`.

### Deliberate deviations / could-not-fully-verify (flow)
- **Drag-to-reorder is not wired.** The handle is decorative (as the
  original already documented). True drag reorder needs a gesture/reorder
  list library that is not installed, and the briefing forbids adding anim
  infra. `order` is fully backed, so reorder can be added later without a
  data change. TODO: reorderable list.
- **Per-step editing** (goal / instructions / required) was removed with
  the invented panel. `updateFlowStep` supports all of it; a detail editor
  (not in these screenshots) should host it. TODO.

---

## Booking rules

- [x] Single rounded card — margin `16 18 8`, radius 14, bg `--s1`,
      border `--line`, `overflow: hidden`; rows `13 15` with `--line`
      dividers, last row no divider.
- [x] Confirmation window / Approval timeout / Overbooking rows — label
      `14/500/--tx`, value `13.5/--t2` right-aligned (`min` / `×` units).
- [x] "If you don't answer in time" — label then a segmented track: bg
      `--field`, border `--line2`, radius 11, padding 3, gap 2; buttons
      `flex 1`, padding-v 8, radius 8, `13/600`; **active fill `--tx`
      (cream) with `--bg` text** — this is the design's rules segmented
      and differs from the shared sage `SegmentedControl` 'track' variant,
      so it is drawn inline (shared component left untouched for the
      behaviour screen owned by another agent). Writes
      `approval_timeout_behavior` (hold / auto_approve).
- [x] Quiet hours — label left, `start – end` on the right of the same row
      (matches the design's single-line "22:00 – 08:00").
- [x] Header unified to the shared `Header` (sage `‹`, `17/700` title,
      bottom border) used by hours/flow, replacing the old `ScreenHeader`
      wrapper — same visual, consistent construction.
- [x] Replaced the effect-based prop→state sync in both editable rows with
      the render-phase "adjust state on prop change" pattern (clears the
      `react-hooks/set-state-in-effect` lint the old code carried).

### Deliberate deviations (rules)
- **Values stay editable** (borderless right-aligned inputs) rather than
  the design's static text. This is the pre-approved deviation noted in
  `STATE_INVENTORY.md` (rules → "app keeps editable inputs"). They are
  styled (`13.5/--t2`, no box) to read as the design's plain values while
  remaining tappable; all five map to real `tenants` columns.

---

## States not fully verifiable here
Only the default state has a reference screenshot for each screen. Loading
(ActivityIndicator) and error ("Could not load …") states render and are
asserted in tests but have no reference to pixel-match. Emulator screenshot
verification is left for consolidation.
