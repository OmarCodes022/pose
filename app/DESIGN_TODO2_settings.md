# DESIGN TODO 2 — Settings + sub-screens (exhaustive + animation pass)

Scope: `SettingsScreen`, `TenantSettingsScreen` (behavior), `AppLanguageScreen`,
`RulesScreen`, `AddressScreen`, `DataPrivacyScreen`, `SmsSettingsScreen`, and the
shared `SegmentedControl`. Design source: `posé - AI Receptionist.html`
(`screen==='settings'|'behavior'|'applang'|'rules'|'address'|'privacy'|'sms'`).

Pass 1 had already ported the static layout/metrics faithfully (radii, colors,
spacing, icons all matched the design CSS on re-audit). This pass adds the
**animations** — the big miss — plus the exact press/toggle feedback and a couple
of metric nits.

## Shared animation helpers (new) — `app/src/components/anim/`
- [x] `FadeSlideIn` — the design's `scrIn` keyframe (`opacity 0→1`,
  `translateY 8px→0`, `.3s ease-out`). Mount entrance; accepts `delay` for stagger.
- [x] `PressableScale` — the design's `transition:.2s` press feedback on
  interactive elements (eases opacity→0.62 + scale→0.98 while held, ~130ms).
  Single animated host node, preserves `testID`/`onPress` (tests unaffected).
- [x] `AnimatedToggle` — the posé switch. Design swaps `justify-content` to jump
  the knob; here the knob eases across (`translateX 0→19`, geometry 46×27 / pad
  2.5 / knob 22 exactly per design) and the track cross-fades off→on colour (~190ms).
- [x] `PulseRing` — the design's `ring` keyframe
  (`0%{scale .85;opacity .5} 80%{scale 1.5;opacity 0} 100%{opacity 0}`, ~2.6s loop).
- [x] Used `useState(() => new Animated.Value())` (not `useRef().current`) so the
  helpers are lint-clean under the repo's `react-hooks/refs` rule.

## SettingsScreen (`screen==='settings'`)
- [x] Entrance: staggered `scrIn` across header → profile → app-language →
  kill-switch → "Your studio" group → "Connection & data" group → sign-out
  (55ms per step). Design applies one wrapper `scrIn`; brief asked for the stagger.
- [x] Press feedback on every list `Row` (was a plain `Pressable`).
- [x] Kill-switch: replaced the justify-content jump with `AnimatedToggle`
  (sliding knob + track colour fade). Wiring (`ai-kill-switch` testID, PATCH) intact.
- [x] Press feedback on the Sign-out button.
- [x] Re-audited every metric vs design CSS (eyebrow `.16em`/1.76, serif title 31 /
  `.2px`, cards radius 16, icon boxes 34 / radius 10, dividers `marginLeft:62`,
  section labels `.13em`/1.43, chevron 19) — all already correct, no change needed.

## TenantSettingsScreen (`screen==='behavior'`)
- [x] Entrance: `scrIn` staggered over the Languages group (0ms) and the
  Personality group (70ms).
- [x] Back chevron → `PressableScale` (+`hitSlop`).
- [x] tutoiement / emoji rows → `AnimatedToggle` (was justify-content jump).
- [x] Tone / message-length pickers get press feedback via `SegmentedControl`
  (chip variant) — see below. Metrics (30×30 lang chip / radius 9, Default badge
  radius 7, picker chips radius 10 / 12.5px) already matched.

## AppLanguageScreen (`screen==='applang'`)
- [x] Entrance: description fades in, then each language row staggers
  (`60 + i*45`ms).
- [x] Rows → `PressableScale` (selected-row sage-dim bg + `✓` preserved).

## RulesScreen (`screen==='rules'`)
- [x] Entrance: `scrIn` on the rules card.
- [x] Timeout-behavior picker gets press feedback via `SegmentedControl` (track
  variant). NumberRow / QuietHours editing wiring preserved (deliberate deviation
  from the design's read-only rows — this screen restores the edit surface).

## AddressScreen (`screen==='address'`)
- [x] Entrance: studio field → access field → share card stagger (0/60/120ms).
- [x] Share toggle → `AnimatedToggle` (`share-address-toggle` testID + PATCH intact).
- [x] Label letter-spacing 0.5 → 0.55 (`.05em` × 11px) to match design exactly.

## DataPrivacyScreen (`screen==='privacy'`)
- [x] Entrance: EU note → retention/export card → danger zone stagger (0/60/120ms).
- [x] Back chevron, Export, and Delete buttons → `PressableScale`.
- [x] Delete button: kept the type-to-confirm gate; wrapped in a dim (`opacity:0.5`
  when not confirmable) so the press-feedback opacity animation doesn't fight the
  disabled state. Deliberate deviation retained: the design shows a bare red
  "Delete everything" button; the app gates it behind typing the exact business name.

## SmsSettingsScreen (`screen==='sms'`)
- [x] Entrance: icon block → info card → footnote stagger (0/70/130ms).
- [x] `PulseRing` (blue) added behind the SMS icon — the design draws this ring on
  the SMS icon.
- [x] Info card padding 15 → `14/15` to match design.
- [x] Deliberate deviation retained: the design shows SMS as *active* (number +
  "SMS active"); the app honestly shows "not connected yet" because there is no SMS
  backend. Copy/wiring untouched; only the visual polish + ring added.

## SegmentedControl (shared)
- [x] Both variants (chip + track) now use `PressableScale` for the `.2s` press
  feedback. Active/inactive colours + metrics unchanged (they already matched).

## Verification
- `npx tsc --noEmit`: clean.
- `npm test`: 327/327 pass (34 across the eight owned suites).
- Lint: the anim helpers + all owned screens add **zero** new errors. Three
  pre-existing `react-hooks/set-state-in-effect` errors remain in Address/Rules
  edit effects (present verbatim at HEAD, untouched by this pass).
