# DESIGN_TODO3 — Track A: Calendar + bookings

Design-parity pass against the fresh reference screenshots
(`design/reference/calendar-01-day.jpg`, `-03-week.jpg`,
`-02-bookingdetail.jpg`, `newbooking-01-default.jpg`) and the design source
(`design/pose.dc.latest.html`).

Owned files: `CalendarScreen.tsx`, `BookingDetailScreen.tsx`,
`NewBookingScreen.tsx`, `DayTimeline.tsx`, `WeekTimeline.tsx`.

## CalendarScreen (day + week)
- [x] Header: `STUDIO LÉA` eyebrow (11px/700/.16em/upper) + serif `Calendar`
  (Spectral 31/500) + Day/Week segmented toggle (active = `--tx` bg, `--bg`
  text) — already matched design source, verified 1:1.
- [x] Date nav: circular prev/next (32px, `--s1`, `--line2`) + `Tue · Jul 22`
  (15/600) + `TODAY` sage pill (10.5/700, `--sage`/`--sage-dim`, r7) — matched.
- [x] Day timeline: 58px/hour grid, hour gutter labels, state-tinted blocks,
  awaiting pulse dot, NOW marker (red dot at gutter edge + red line + `NOW`
  label) — matched `dayLayout` S-map exactly.
- [x] Week: day rows MON21…SUN27, state-colored time chips, `Closed` serif
  italic, selected-day sage row — matched `weekLayout` C-map.
- [x] `+ New booking` outline button + "What the colours mean" legend render
  after both day and week bodies — matched (legend is present in the design
  source lines 514-521; it was merely scrolled out of the reference shots).
- No changes needed; screen already tracked the current design.

## DayTimeline / WeekTimeline
- [x] Block state styles (confirmed/tentative/awaiting/fallback) verified
  against `S` map (1224) and week `C` map (1742). No changes.
- [x] Uses REAL bookings API + booking state machine (no mock data).

## BookingDetailScreen (bottom sheet)  — CHANGED
- [x] Grabber, `BOOKING`/status badge row, serif name, service, sage "when",
  Confirm (sage, only when not confirmed), Open chat / View contact row,
  Reschedule (outline), Cancel booking (red) — layout matched.
- [x] **"When" line now relative** — design shows `Today · 15:00`
  (`bkWhen = today + ' · ' + time`). Was a full `Monday, 15 January 15:00`.
  Now renders `Today · HH:MM` for today, else `Tue, Jul 22 · HH:MM`.
- [x] **Removed invented History block** — the design sheet ends at
  `Cancel booking`; there is no history list (rule 2: remove surfaces the
  design lacks). `state_history` is still returned by the API, just not shown.
- [x] **Reschedule routes to New booking** — matches the design's
  `bkReschedule` (→ `newBooking` screen), seeded with the slot's date.
  Removed the invented inline ISO-string TextInput ("Save new time").

## NewBookingScreen — CHANGED
- [x] Back header, SERVICE / CUSTOMER, DATE/TIME row, blue "manual bookings
  skip the AI flow" note, sage Create button — matched tokens.
- [x] **Service is now pre-filled** — design default shows a single service
  field (`Massage suédois · 60 min`) with a chevron, not a list. First service
  is used until the user picks another (derived `activeService`, no stored
  default → keeps `react-hooks/set-state-in-effect` clean). Tapping the field
  expands a picker listing every service with a ✓ on the active one.
- [x] Create button now gated on customer only (service always pre-filled).

## Deliberate deviations
- Back glyph is `‹` (iOS chevron) not the reference's `←`; kept consistent
  with every other back button in the app (design uses a platform-dependent
  `backIcon`). Left as-is for app-wide consistency.
- Customer search placeholder is English "Search by name or phone"; the design
  mock hardcodes French "Nom ou téléphone…" even in EN. Kept the properly
  i18n'd English string.
- Reschedule cannot move a booking in place (no reschedule-picker exists in
  the design); it opens the New booking flow exactly as the prototype does.
  True in-place reschedule is a backend/UX gap, not this pass.

## Could not fully verify
- Live emulator screenshot parity (fonts/tints on device) — left for
  consolidation. All five suites (30 tests) pass; tsc + eslint clean.
