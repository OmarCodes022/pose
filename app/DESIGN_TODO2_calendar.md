# DESIGN_TODO2 — Calendar + Bookings (exhaustive detail + animation pass)

Source of truth: `posé - AI Receptionist.html` — screens `screen==='calendar'`
(day + week), `screen==='newBooking'`, and the booking sheet (`bkOpen`).
Every metric below was read from the design's inline styles / JS layout
getters (`calHours`, `dayLayout`, `weekLayout`) and reconciled against the
RN StyleSheets.

## Shared animation helpers — `app/src/components/anim/` (new)
Built on RN stock `Animated` (no reanimated/moti in the app). Each is
generic + self-contained (a dedupe pass reconciles duplicates at merge).
- [x] `ScrIn` — `@keyframes scrIn{opacity 0→1; translateY 8→0}` `.3s ease`
      (mount entrance; `delay` supports per-index stagger).
- [x] `PulseGlow` — `@keyframes pulseGlow{1 → .4 → 1}` infinite loop.
- [x] `SheetUp` — `@keyframes sheetUp{translateY(100%)→0}` `.22s ease`
      (measures its own height so the translate is a true 100%).
- [x] `PressableScale` — `transition:.2s` press feedback (scale + opacity;
      `restOpacity` doubles as the disabled dim so it never fights a
      disabled style).
- [x] Lint-clean: helpers hold the `Animated.Value` in `useState`, not a
      ref, to satisfy the project's `react-hooks/refs` rule.
- [x] `anim.test.tsx` asserts each wrapper mounts + renders children and
      that `PressableScale` forwards / gates presses.

## CalendarScreen (`screen==='calendar'`)
- [x] Screen entrance: wrap content in `ScrIn` (design: whole calendar is
      `animation:scrIn .3s ease`). Added `screen` style `paddingBottom:16`
      to match the design wrapper.
- [x] Day/Week toggle buttons → `PressableScale` press feedback. Active =
      `--tx` bg / `#141310` fg, inactive = transparent / `--t2` (already
      matched; confirmed against `calDayBg/Fg`).
- [x] Prev/Next nav buttons → `PressableScale` (scale 0.9). testIDs
      `cal-prev` / `cal-next` preserved.
- [x] `navGlyph` font-size 18 → **16** (design `font-size:16px`).
- [x] `dateLabel` letterSpacing 0.1 → **0.15** (design `.01em` @ 15px).
- [x] New-booking button → `PressableScale`.
- [x] Verified exact: header eyebrow (11/700/.16em/upper/t3), serif title
      31/500/.2px, toggle container (s2 bg, line2 border, r11, pad3 gap2),
      today pill (sage-dim, r7, 10.5/700/.04em), legend card (s1, r16,
      line border, swatches confirmed/tentative/awaiting).

## DayTimeline (`calDayMode`)
- [x] Awaiting status dot wrapped in `PulseGlow 1.6s` (design:
      `animation:pulseGlow 1.6s infinite`). Added an `awaiting` render test.
- [x] Verified exact metrics (already correct, kept): px-per-minute =
      **58/60** (design hour lines at `top:i*58`), hour label
      38px/right/10.5/t3 translateY(-6), 1px `--line` hour rules, block
      radius 10, padding 5×9, block state styles (confirmed sage-dim +
      3px sage edge + rgba(168,198,160,.32) border; awaiting amber-dim +
      3px amber edge + .4 border; tentative s1 + 1px dashed
      rgba(226,192,138,.7); other muted). now-line: 9px danger dot
      (margin-left -3), 1.5px .7-opacity bar, `now` label 9/700/.08em.

## WeekTimeline (`calWeekMode`)
- [x] Audited every metric against `weekLayout` — all already exact (row
      gap11/pad11×9/r13, today row `--sage-dim`, weekday 10/700/.08em with
      sage-when-selected, Spectral 19 date, chips r8/pad4×8 with 6px dot,
      `Closed` 12/italic/t3). No design animation on week rows
      (`grep animation:` empty there) → left un-animated per "only where
      the design applies it"; covered by the screen-level `ScrIn`.

## NewBookingScreen (`screen==='newBooking'`)
- [x] Screen entrance: root wrapped in `ScrIn` (design:
      `animation:scrIn .3s ease` on the whole screen incl. sticky header).
- [x] Back button → `PressableScale` (scale 0.9).
- [x] Service / Customer select rows → `PressableScale` (scale 0.99).
- [x] Create button → `PressableScale`; disabled dim handled via
      `restOpacity` (removed the now-dead `createBtnDisabled` style +
      unused `Pressable` import).
- [x] Verified exact (already matched, kept): field label 11/700/.05em,
      field/input (field bg, line2 border, r12, pad13×14, 14.5), chevron
      18/t3, date+time row gap11, blue note (blue-dim bg,
      rgba(157,180,208,.22) border, 8px blue dot, 12.5/t2/1.45), create
      button (sage bg, #141310 text, r13, 14.5/700).

## BookingDetailScreen (booking sheet `bkOpen`) — biggest change
The design presents this as a **bottom sheet over a scrim**, not a full
page. Restyled the presentation to match while preserving 100% of the
wiring (same queries, actions, navigation targets, testIDs).
- [x] Scrim `rgba(5,5,5,.55)` filling the screen; tap-to-dismiss target
      (`accessibilityLabel="Close booking"`) → `navigation.goBack()`
      (mirrors the prototype's full-bleed close button under the sheet).
- [x] Sheet card anchored bottom: `--s2` bg, top corners **22px**, 1px
      `--line2` top border, pad `8 / 16 / 18 (+safe-area bottom)`.
- [x] Grabber handle 38×4, r2, `--line2`, centered, margin `4 auto 12`.
- [x] `SheetUp .22s` entrance on the card.
- [x] `BOOKING` eyebrow 12.5/700/.04em + status pill 11/700/.03em (r8,
      state color/bg) on one row, marginBottom 14.
- [x] Serif name 22/500 (still a Pressable → customer sheet), service
      13.5/t2 (mt3), sage `when` 13.5/600 (mt6).
- [x] Actions restyled to sheet order + exact button specs, each via
      `PressableScale`: Confirm (sage, r13, 14.5/700) → row [Open chat |
      View contact] (s1, line2 border, r13, 13.5/600) → Reschedule
      (outline line2, r13, t2) → Cancel (borderless danger text). Actions
      block `marginTop:16` from `when` (design confirm mt16).
- [x] Loading + error states also render inside the sheet chrome.
- [x] Migrated the screen's inline styles to a `StyleSheet`.

## Deliberate deviations (noted)
1. **Booking detail stays a pushed stack screen**, presented visually as
   a sheet. A true transparent-modal presentation would require editing
   `CalendarNavigator.tsx`, which is outside this task's file scope, so
   the scrim is drawn by the screen itself (top area dims, card rises).
2. **History section retained** inside the sheet (the design sheet has no
   history block). It renders real `state_history` data — dropping it
   would be a functional regression — so it lives in the scrollable sheet
   body, styled to match (t3, 12.5). Sheet caps at `maxHeight:92%` and
   scrolls.
3. **Reschedule inline date input retained** (design shows only the
   Reschedule button). It is real functionality and is kept.

## Verification
- [x] `npx tsc --noEmit` clean.
- [x] `eslint` clean on all touched files.
- [x] `jest` green: 35 tests across the 6 relevant suites (added anim
      suite + awaiting-dot + sheet-chrome assertions).
