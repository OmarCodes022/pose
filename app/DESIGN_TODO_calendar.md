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
