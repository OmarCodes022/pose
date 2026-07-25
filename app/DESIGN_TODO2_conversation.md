# DESIGN_TODO2 — Conversation screen (detail + animation pass)

Branch: `worktree-agent-a1797b3e4e137ac3c`
Scope: `ConversationScreen.tsx`, `ApprovalCard.tsx`, `FlowProgress.tsx`,
shared `components/anim/*`.
Design source: `posé - AI Receptionist.html` (`screen==='conversation'`,
keyframes block at top-of-file `<style>`).

## Shared animation helpers (new) — `app/src/components/anim/`
- [x] `FadeSlideIn` — **scrIn** `opacity:0→1 + translateY:8→0`, `.3s ease`
      (variants via `duration`/`delay`; `fade` toggle so a parent owns the
      fade while children only stagger-slide).
- [x] `PulseView` / `usePulse` — **pulseGlow** `1→.4→1` loop, configurable
      period + per-dot `delay`.
- [x] `Ring` — **ring** `scale .85→1.5, opacity .5→0` loop (~2.5s), absolute
      halo that doesn't affect layout.
- [x] `PressableScale` — **transition:.2s** press feedback (scale 0.96 + dim
      to 0.85 over 120ms), passes all touch props through to `Pressable`.
- [x] Animated values held in `useState(() => new Animated.Value())` (not
      `useRef().current`) so render can read them without tripping
      `react-hooks/refs`. Loops start in `useEffect` and stop on unmount.

## ConversationScreen
- [x] **scrIn** entrance on the whole screen (design: outer div
      `animation:scrIn .3s ease`) — root wrapped in `FadeSlideIn`.
- [x] **scrIn (staggered)** per message bubble — each `MessageBubble` wraps
      itself in `FadeSlideIn` (slide-only, `delay = min(index,8)*45ms`) so
      the screen owns the fade and rows settle in sequence. New messages on
      refetch animate individually (only newly-mounted rows).
- [x] AI status dot: **pulseGlow 2s** (design has exactly this) — was a
      static dot. Radius corrected 4 → 3.5 (7px dot).
- [x] AI status dot: expanding **ring** behind the dot when `ai_status ===
      'auto'` — the live "AI is replying" indicator (see deviations).
- [x] **"AI is replying" typing indicator** (design `typingVisible`): sage
      right-aligned bubble, `posé AI` label, three **pulseGlow** dots
      (1.2s, staggered 0/.2/.4s), caption "writing a reply…", bubble radii
      `20 20 7 20`, padding `11×14`, border `rgba(168,198,160,.32)`.
- [x] Press feedback (`PressableScale`) on Take over / Resume AI (status
      bar) and the composer + / send buttons.
- [x] Verified against design (already correct, left as-is): header layout,
      avatar 37px, search field, bubble bg/border/radii per side, timestamp
      10px, delivery ticks (`letterSpacing:-1.5`), composer field radius 20,
      38px round buttons, channel chip.

## ApprovalCard
- [x] **scrIn** entrance (`FadeSlideIn`, 220ms) — the card slides/fades in.
- [x] Header amber dot: **pulseGlow 1.8s** (design has exactly this) — was
      static.
- [x] Press feedback (`PressableScale`) on Approve / Reject / Propose /
      Send proposal / Regenerate / Send reply.
- [x] Drop shadow matched to design `box-shadow:0 20px 44px -26px
      rgba(0,0,0,.85)` → `shadowOpacity .6`, `shadowOffset {0,16}`,
      `shadowRadius 22`, `elevation 10`.
- [x] Verified correct: amber header tint, card radius 18, border
      `rgba(226,192,138,.34)`, sage draft block, button radii/colors.

## FlowProgress
- [x] **pulseGlow 1.6s** on the current-step marker (live indicator) — the
      other marks stay static, matching the design's static done/pending
      chips.
- [x] Verified correct: chip padding `4×9`, radius 9, gap, amber-dim current
      pill, mark 11px / label 11.5px semibold.

## Deliberate deviations (documented)
1. **Typing indicator trigger.** The prototype toggles `typingVisible` from
   canned demo state; the real app has no "typing" signal in
   `ConversationDetail`. Chosen heuristic: show it when `ai_status==='auto'`
   **and** the last non-deleted message is the customer's (AI is composing a
   reply) and search is closed. Faithful to the status label "AI is
   replying" without fabricating a data field.
2. **Ring behind the status dot.** The design's conversation status dot uses
   only pulseGlow (ring appears on other live dots elsewhere). The briefing
   explicitly asked for the ring on the "AI is replying" indicator, so it is
   added for `auto` only — an intentional enhancement, not a design mismatch.
3. **Per-message stagger.** The design applies scrIn once at screen level,
   not per row. The per-screen brief explicitly requested staggered bubble
   entrances, so bubbles slide-in individually (screen owns the fade to
   avoid a double opacity ramp).
4. **Skipped design-only demo affordances** with no backing data: the
   `Suédois · 15:00` slot badge in the approval header, the blue
   "address shared on confirm" note, the `cardDone` confirmation chip, and
   the address-card message. These are prototype fixtures, not app data.

## Status
- `npx tsc --noEmit`: clean.
- `npx jest` (full app suite): 60 suites / 335 tests green (includes 6 new
  anim tests + 2 new typing-indicator assertions).
- `npx eslint` on all owned files: clean (no new lint problems; pre-existing
  repo lint errors are in unrelated screens).
