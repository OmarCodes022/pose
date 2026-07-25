# DESIGN TODO 3 — Settings home + SMS (Track A)

Area owner files: `app/src/screens/SettingsScreen.tsx`,
`app/src/screens/SmsSettingsScreen.tsx`.
Spec = reference screenshots + `pose.dc.latest.html` (`isSettings`, `isSms`).

## Settings home (`settings-01-top.jpg`, `settings-02-bottom.jpg`)

- [x] STUDIO eyebrow (11px, 700, .16em, uppercase, t3) — real `business_name`.
- [x] Serif "Settings" title (Spectral 500, 31px, .2px).
- [x] Profile card: 50px round clay-dim avatar + serif initial, name (16.5px 700),
      role subtitle "Massage therapist · Paris". Radius 16, s1, 1px line.
- [x] "App language" row: globe tile, title 14.5/600, trailing value (English,
      13px 600 t3) + chevron. Value driven by real `tenants.app_locale`.
- [x] "AI kill switch" card: rounded tile (sage-dim/amber-dim by state), inner
      rounded square glyph, title 14.5/700, subtitle "Pause the AI on every
      conversation" (t2), pill toggle. Wired to real `tenants.ai_globally_paused`
      via PATCH `/tenant`; toggle sage-on / s3-off matches design switch geometry.
- [x] "YOUR STUDIO" section label (11px 700 .13em uppercase t3).
- [x] Rows Services / Availability / Conversation flow / AI & languages /
      Booking rules / Address & access — each: 34px rounded icon tile (exact
      dim/hue per design), title 14.5/600, subtitle 12/t3, chevron, 62px-inset
      dividers. CSS-drawn glyphs ported 1:1 (circle, clock, 3-dot flow, bubble,
      checklist, map-pin).
- [x] "CONNECTION & DATA" section label.
- [x] **FIXED: WhatsApp/SMS status is now a sub-LINE under the title (dot +
      coloured label), not a right-aligned trailing value.** The previous pass
      rendered WA status as `trailing`; the reference puts "• Linked" / "• Active"
      directly beneath the row title. Added a `StatusLine` helper + `subNode` prop
      on `Row`. WhatsApp status colour/label come from the real `/wa-session`
      query.
- [x] SMS row: blue-dim speech-bubble tile, title "SMS", honest status sub-line
      (see deviation below).
- [x] Data & privacy row (lock glyph).
- [x] "Sign out" centered, danger red, 13.5px 600. Calls real `signOut()`.

## SMS detail (`sms-01-active.jpg`)

- [x] Sticky header (sage back chevron + "SMS" 17/700) via shared `ScreenHeader`.
- [x] 76px blue-dim icon circle with speech-bubble glyph (3 dots).
- [x] Serif headline (Spectral 24) + status line.
- [x] Blue-dim explainer callout (dot + copy, rounded 14, tinted border).
- [x] "SMS number" row card (label t2 13.5 + mono value), design layout preserved.

## Deliberate deviations (backend reality — Track B gated)

1. **SMS is NOT a live channel.** `BACKEND_GAP_LEDGER` / ROADMAP: SMS has no
   backend (needs a phone-number provider). The design's `isSms` shows an
   "Active" state with a real number `+33 6 00 00 00 21` and a pulsing live ring.
   Honest rendering instead:
   - Settings SMS row status = "Not connected" with a muted (t3) dot, not the
     design's blue "Active".
   - SMS screen headline status = "Not connected yet"; the icon is STATIC (the
     design's live pulse ring is removed so nothing implies an open line).
   - "SMS number" row keeps the design's layout but shows "Not set up" rather
     than fabricating a number.
   - Explanatory note added: SMS needs a provider; WhatsApp is the live channel.
   When the SMS backend lands (Track B), swap these to the real number + Active
   status and restore the pulse ring.

2. **Profile role subtitle is the design's static string** "Massage therapist ·
   Paris". There is no backing column for a role/tagline (`owner_name` is a
   person's name, semantically different), so the design placeholder is used
   verbatim rather than mis-binding `owner_name` into the role slot. Swap when a
   real tagline field exists.

## Verification

- `npx tsc --noEmit`: clean.
- `npx eslint SettingsScreen.tsx SmsSettingsScreen.tsx`: zero new errors.
- `npx jest SettingsScreen SmsSettingsScreen`: 13 passed (added SMS-status +
  number-row assertions).
- Not verified in emulator (consolidation step does final screenshot pass).
  Animations (FadeSlideIn stagger) asserted only via element presence.
