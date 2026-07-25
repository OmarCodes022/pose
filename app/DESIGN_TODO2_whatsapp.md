# DESIGN_TODO2 - WhatsApp status / Onboarding / Login

Exhaustive detail + animation pass. Design source of truth:
`pose.dc.html` (`isWhatsApp` L753, `isOnboarding` L848, `isLogin` L1029).
Keyframes: `scrIn` (L35), `pulseGlow` (L36), `ring` (L38).

Owned files: `LoginScreen.tsx`, `OnboardingScreen.tsx`,
`WhatsAppStatusScreen.tsx` (+ their tests), and shared
`src/components/anim/` (created here).

## Shared animation helpers (new) - `src/components/anim/`
- [x] `ScreenIn` - `scrIn` keyframe (opacity 0->1, translateY 8->0),
      configurable `duration`/`delay`/`distance`. Native driver. Stops on unmount.
- [x] `PulseGlow` - `pulseGlow` keyframe (opacity 1->min->1) as an
      `Animated.loop`, optional phase `delay`. Native driver.
- [x] `Ring` - `ring` keyframe (scale .85->1.5, opacity .5->0) as an
      absolutely-positioned bordered circle filling its relative parent.
- [x] `PressableScale` - `transition:.2s` press feedback: scale + opacity
      dip on press; a disabled button keeps its own style dim and ignores presses.
- [x] Barrel `index.ts`; `anim.test.tsx` asserts each wrapper mounts /
      renders children and `PressableScale` fires/suppresses `onPress`.
- Lint note: initialised each `Animated.Value` via lazy `useState`, not
  `useRef().current`, to satisfy the repo's `react-hooks/refs` rule (a ref
  may not be read during render for interpolation).

## Login (`isLogin`, L1029-1044)
- [x] Hero block (`flex:1;justify-center;align:flex-start`) wrapped in
      `ScreenIn` (design `animation:scrIn .3s ease` on the screen root).
- [x] Brand dot: added the expanding sage `Ring` behind it + a slow
      `PulseGlow` on the dot, over the design's static `box-shadow:0 0 16px sage`
      glow (briefing: add pulseGlow + ring to the brand dot; be aggressive).
- [x] Google + email buttons: `ScreenIn` staggered entrance (delay 120/200ms)
      + `PressableScale` press feedback. Disabled dim (`opacity .5` when no
      `request`) preserved.
- [x] All copy/colours/spacing already matched the design; unchanged.
- [x] Removed now-unused `Pressable` import.

## Onboarding (`isOnboarding` step 0, L873-891)
- [x] Step body wrapped in `ScreenIn` (keeps `flex:1;paddingTop:22`).
- [x] Continue button wrapped in `ScreenIn` (delay 120ms) + `PressableScale`;
      submitting dim (`opacity .6`) + spinner preserved.
- [x] Brand dot: `Ring` + `PulseGlow` over the design's `box-shadow:0 0 10px sage`.
- [x] Language chips -> `PressableScale` for press feedback (design chips
      have `transition`-style interactivity); selected/default styling unchanged.
- [x] Kicker/title/sub/field/help copy + tokens already matched; unchanged.
- [x] Removed now-unused `Pressable` import.

## WhatsApp status (`isWhatsApp`, L753-808)
Functional logic (server-time countdown, no auto-relaunch, "Use a different
number", back nav, exported `PAIRING_CODE_TTL_SECONDS` /
`CONNECTING_TIMEOUT_SECONDS` / `friendlyLinkError` / `ConnectingView`, and
their 21 tests) preserved verbatim - restyle/animate only.
- [x] Whole screen wrapped in `ScreenIn` at a stable tree position inside
      `frame` (design `animation:scrIn .3s ease`) - plays once on mount, not
      on every 3s poll.
- [x] Linked status icon: replaced the static 2px sage border ring
      (`iconRingBorder`, removed) with the animated `Ring` (design draws
      `animation:ring 2.6s` behind the check).
- [x] Pairing code: `PairingCodeView` hero + code card wrapped in `ScreenIn`
      (card staggered, distance 10). Keyed on the code, so a genuinely new
      code remounts and replays the entrance.
- [x] Buttons (`ActionButton` solid/outline) + header back chevron ->
      `PressableScale` press feedback; disabled dim (`btnDisabled`) preserved.
- [x] Broken-link (disconnected/banned) + chat-bubble (not-linked) glyphs,
      reply-only card, link card, QR wrap: tokens already matched; unchanged.
- [x] Removed now-unused `Pressable` import.

## Deliberate deviations
- Brand-dot `pulseGlow` + `ring` on Login/Onboarding are additive: the
  design's static CSS only has a `box-shadow` glow there. Added per the
  briefing's explicit instruction ("brand dot's pulseGlow + the ring glow
  behind it ... be aggressive").
- WhatsApp screen keeps the app's real state machine (linked / connecting /
  QR / pairing-code / disconnected / banned / not-linked + error/loading),
  which is richer than the prototype's mocked states. Design visuals/animation
  applied within that machine; no behaviour changed.
- Pre-existing `react-hooks` lint errors in the WhatsApp countdown /
  remembered-number effects (lines ~139/145/148/274) are untouched preserved
  logic, not introduced here.

## Verification
- `npx tsc --noEmit` - clean.
- `jest` full app suite - 60 suites / 332 tests pass (incl. all 21 WhatsApp,
  2 Login, 4 Onboarding screen tests + 5 new anim-primitive tests).
- `eslint` on `src/components/anim`, `LoginScreen.tsx`, `OnboardingScreen.tsx`,
  `anim.test.tsx` - clean.
