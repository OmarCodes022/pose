# DESIGN_TODO2 — Inbox + shared animation foundation

Exhaustive detail + animation pass against the posé design
(`screen==='inbox'`, `pose.dc.html` lines 93-193, keyframes lines 35-39).
Source of truth: the design's inline CSS. Everything below is done.

## Shared animation foundation — `app/src/components/anim/`

Built on RN `Animated` (no reanimated/moti in the app). Generic + reused
by other screens. One helper per design keyframe.

- [x] `useEntrance` / `Entrance` — the `scrIn` keyframe
      `from{opacity:0;translateY(8px)} to{opacity:1;translateY(0)}` `.3s ease`.
      Configurable `delay` (for per-index list stagger), `duration`
      (.18/.2/.3s variants), `distance`.
- [x] `PulseDot` — the `pulseGlow` keyframe `0/100%{opacity:1} 50%{opacity:.4}`
      infinite. Configurable `duration` (1.2-2s) + `delay` (staggered live
      dot rows) + `min`.
- [x] `Ring` — the `ring` keyframe `0%{scale(.85);opacity:.5}
      80%{scale(1.5);opacity:0} 100%{opacity:0}` ~2.4-2.6s infinite.
- [x] `Blink` — the `blink` keyframe `0/100%{opacity:.2} 50%{opacity:1}`
      (typing/cursor). Provided for reuse (chat screen).
- [x] `SheetUp` — the `sheetUp` keyframe `from{translateY(100%)} to{0}`
      `.22s ease`. Measures its own height (RN has no % transforms).
      Provided for reuse (bottom sheets/menus).
- [x] `usePressScale` — the `transition:.2s` interactive press feedback
      (scale + opacity dip) for Pressables.
- [x] `anim.test.tsx` — asserts every primitive mounts + renders children.

## Header block (design lines 95-109)

- [x] Whole inbox container has `animation:scrIn .3s ease` in the design;
      re-expressed as a **staggered** entrance per the briefing: header
      block enters first (`Entrance delay={0}`).
- [x] Eyebrow: 11px / 700 / letter-spacing .16em (=1.76) / uppercase / t3. (already matched)
- [x] Title: Spectral 31px / 500 / letter-spacing .2px / margin-top 3px. (already matched)
- [x] **AI pill** (`AiPill.tsx`): dot 8px; when `on`, the design draws an
      expanding accent ring `inset:-3px;border:1.5px;animation:ring 2.4s`.
      Was a **static** ring in pass 1 → now the animated `Ring` (2.4s).
      Pill padding 7/11, radius 12, gap 7, label 12px/700/.02em. (metrics already matched)
- [x] AI pill press feedback (`usePressScale`).
- [x] Settings avatar: 42px circle, clay-dim bg, clay Spectral 18px/500,
      1px line border. (already matched)

## Search field (design lines 111-116)

- [x] Wrapper `Entrance delay={35}` (staggered).
- [x] field bg, 1px line2, radius 13, padding 10/13, gap 10. (already matched)
- [x] Search glyph ring 11px/2px + 6x2 handle rotate 45. (already matched)
- [x] input 14px; clear ✕ 15px t3 when querying. (already matched)

## WhatsApp offline banner (design lines 119-125)

- [x] Wrapper `Entrance delay={60}`.
- [x] **Danger dot** has `animation:pulseGlow 1.6s infinite` — was static →
      now `PulseDot size={8} duration={1600}`.
- [x] bg rgba(229,143,130,.12), border .32, radius 14, padding 12/14. (already matched)

## AI-paused notice (design lines 128-134)

- [x] Wrapper `Entrance delay={60}`.
- [x] Amber dot is **static** in the design (no animation) → kept static. (correct)
- [x] amber-dim bg, .32 border, radius 14, padding 11/14. (already matched)

## Awaiting-approval banner (design lines 136-142)

- [x] Wrapper `Entrance delay={75}`.
- [x] `ApprovalBanner`: 34px amber-dim square, Spectral 16px count, label
      13.5px/600, chevron/check 17px. (already matched)

## Filter chips (design lines 144-148)

- [x] Row `Entrance delay={90}`.
- [x] chips padding 8/15, radius 11, 13px/600, active tx bg / bg fg. (already matched)
- [x] **Press feedback** (`usePressScale` scale .95) added.

## Conversation rows (design lines 151-186)

- [x] **Staggered entrance**: each row `Entrance delay={110 + min(i,10)*40}`,
      `distance={10}`. (Design applies one container scrIn; briefing asks
      for per-row stagger — implemented.)
- [x] Row: gap 13, padding 13/20/13/18, border-left 3px (amber when needs). (already matched)
- [x] Avatar 47px, Spectral 16px/600 initials, 14px status dot / 2.5px s0
      border. (already matched)
- [x] Name 15.5px/600 — **added letter-spacing .01em (=0.15)** (was missing).
- [x] Channel glyph 16px sage-dim chip + bubble; time 12px, unread bold. (already matched)
- [x] Preview 13.5px t2; APPROVE pill 10.5px/700/.04em uppercase amber; unread
      badge min-w 20 / 20h / radius 10. (already matched)
- [x] **Row press feedback** (`usePressScale` opacity .55, no scale — avoids
      list jank).

## FAB (design line 190)

- [x] `Fab.tsx`: 54px sage disc, shadow, message glyph. (already matched)
- [x] **Press feedback** (`usePressScale` scale .9) — the design's
      transition:.2s interactive dip. (no keyframe animation on the FAB in
      the design, so no entrance/loop added.)

## Deliberate deviations

- Design applies a **single** `scrIn` to the whole inbox container; the
  briefing explicitly asks for a **staggered** entrance across header
  blocks + rows, so each block/row animates on its own per-index delay.
  Richer than the raw design but matches the briefing's intent.
- Row press feedback uses **opacity only** (scale 1) so pressing a row in
  a list does not visibly reflow neighbours.
- Swipe-actions (pin/mute/mark/archive per row) and pinned/muted glyphs
  from the design's horizontal-scroll rows are **out of scope** (no
  backend wiring); left unchanged from pass 1.

## Verification

- `npx tsc --noEmit` — clean.
- `jest` full suite — 60 suites / 332 tests green (5 new anim tests).
