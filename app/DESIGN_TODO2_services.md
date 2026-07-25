# DESIGN TODO 2 — Services / ServiceEdit / Hours / Flow (detail + animation pass)

Source of truth: `posé - AI Receptionist.html` (`screen==='services'|'serviceEdit'|'hours'|'flow'`).
Pass 1 already ported layout/metrics faithfully; this pass adds the **animations**
(the big miss) and reconciles remaining detail nits. All boxes below are done.

## Shared animation helpers (new) — `app/src/components/anim/`

- [x] `Entrance` — the design's `scrIn` keyframe (`opacity 0→1`, `translateY 8→0`,
  `.3s ease`). Built-in `Animated` mount entrance; `delay` prop staggers list rows,
  `duration`/`distance` cover the `.18s`/`.2s` variants. `useNativeDriver: true`.
- [x] `PressableScale` — press feedback for the design's `transition:.2s` interactive
  elements. Dips scale (→0.97) + opacity on `pressIn` (120ms), springs back on
  `pressOut` (200ms). Preserves the full Pressable contract (onPress/testID/disabled/
  hitSlop). `baseOpacity` prop composes with a resting dim (e.g. inactive rows).
- [x] `AnimatedToggle` — the pill toggle, animated: knob slides + track colour
  cross-fades over `.2s` (single JS-driven value; colour interpolation is not
  native-drivable). Skips the no-op mount animation. Sizable (settings 46×27 knob 22,
  flow 42×25 knob 20).
- [x] Barrel `index.ts`; unit tests in `anim.test.tsx` (mounts + Pressable contract).
- [x] Lint-clean: Animated values via lazy `useState` init (no ref-access-during-render).

## Services (`ServicesScreen.tsx`)

- [x] `scrIn` entrance on the header (design animates the whole screen wrapper).
- [x] **Staggered** `scrIn` on each service row (per-index delay 45ms) + on the
  Add-service button (after the rows). Loading / error / empty states also enter.
- [x] Press feedback on rows, the Add-service button, and the header back chevron
  (`PressableScale`; back uses a deeper 0.86 scale).
- [x] Inactive-row dim moved to `baseOpacity` so press feedback composes with it
  (was a static `opacity` that the animated opacity would have overridden).
- [x] Name letter-spacing set to exact `.01em` → `0.155` at 15.5px (was 0.15).
- [x] Verified vs design: 44×44 tint tile r13, 14px dot, meta `--t2`, active tag
  11px/700/`.04em`/uppercase sage-or-t3, add button r13 1.5px `--line2`. All match.

## ServiceEdit (`ServiceEditScreen.tsx`)

- [x] `scrIn` entrance on header + on the form body (single wrapper, `.3s`, delay 60ms),
  matching the design's one-wrapper animation.
- [x] Animated `Toggle` (the exported settings pill) now slides + cross-fades.
- [x] Press feedback on: header Save, main Save button, the Active-toggle row,
  and "+ Add language".
- [x] Verified vs design: field boxes `--field`/`--line2`/r11/11×13/14.5px, section
  labels 11px/700/`.05em`/uppercase `--t3`, description 13.5px `--t2` line-height 1.4→19,
  AI-notes min-height 52, Active box r13 `--s1`, Save sage `#141310` 14.5/700. All match.
- [x] Deliberate deviation kept: per-language rows (SPEC 10.5) instead of the design's
  single static FR label block — functional wiring, not restyled.

## Hours (`HoursScreen.tsx`)

- [x] `scrIn` entrance on header; **staggered** entrance across the weekly section
  label, each weekday row, the exceptions label, each exception card, and the
  add-exception form (per-index 35ms). Loading / error states enter too.
- [x] Press feedback on: per-interval Remove, the per-day Add, exception Remove,
  the Closed/Modified kind chips, and the "+ Add exception" dashed button.
- [x] Verified vs design: section labels `.13em`→1.43, weekday label width 88/13.5/600
  `--t2`, time chip `--s2`/`--line2`/r9/6×11 13px, closed = italic 13px `--t3`,
  exception card r13 `--s1`, badge 10.5px/`.04em` danger on `rgba(229,143,130,.13)` r8,
  add-exception dashed 1.5 r13 `--t2`. All match.
- [x] Deliberate deviation kept: "Closed" uses Spectral italic (Hanken italic is not
  loaded); real add/remove controls retained (prototype is read-only).

## Flow editor (`FlowEditorScreen.tsx`)

- [x] `scrIn` entrance on header; **staggered** entrance on each step card
  (per-index 50ms) + on the Add-a-step form. Loading / error states enter too.
- [x] Animated `FlowToggle` (42×25) — knob slide + track cross-fade.
- [x] Press feedback on: the enable toggle (deeper 0.9 scale), Move up / Move down /
  Edit control buttons, the expanded Required row, the expanded Save, and the
  "+ Add a step" dashed button.
- [x] Verified vs design: card r14 `--s1`/`--line` opacity 0.5 when off, 3-bar drag
  handle 13×2 `--t3` r1 gap3, number badge 25×25 Spectral 600 12.5 `--t2` r-round,
  label 14.5/600, required tag 9.5px/`.05em` clay-or-t3, goal 12px `--t3`. All match.

## Not applicable to these screens

- `pulseGlow` / `ring` / `blink` / `sheetUp` keyframes — grep confirms the design does
  not use them on any of these four screens (only `scrIn` + `transition:.2s`).
