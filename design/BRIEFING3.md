# Track A — design-parity pass (read fully)

You are one of 9 parallel agents bringing the posé app to **pixel + state
parity** with the CURRENT design. Your unit of work is a STATE, not a screen.
A previous pass matched a STALE design and missed hidden interaction surfaces;
this pass fixes that against fresh reference screenshots.

## Your spec = reference SCREENSHOTS (not HTML)
For every state you own, open the matching reference image with the Read tool
and match it exactly. Images are at absolute paths:
`/path/to/pose/design/reference/<name>.jpg`
Exact CSS values (colors/spacing/radii/type tokens) are in the design source:
`/path/to/pose/design/pose.dc.latest.html`
(grep `screen==='<key>'`, read the `:root` token block once).
Full state list + parity notes: `design/STATE_INVENTORY.md`.
Backend reality (what data exists): `design/BACKEND_GAP_LEDGER.md`.

## Mandate — achieve parity, three rules
1. **Design has a surface the app lacks → BUILD it.**
2. **App has a surface the design does NOT → REMOVE it** (e.g. the invented
   inline Edit/Delete on conversation bubbles must go).
3. **Use REAL backend data/columns — never fabricate.** The schema is rich
   (see the ledger's "Wave 0 VERIFIED" block): `tenants.ai_personality`
   (tone/tutoiement/length/emoji), booking-rules fields, `services.labels`
   (per-lang) + `buffer_min`, `availability_rules`/`_exceptions`, `flow_steps`,
   `customers.tags/notes/blocked`, `conversations.current_step/completed_steps`
   (the flow-progress bar), `tenants.app_locale`. Wire to these, don't mock.

## Match EVERYTHING per element
colors/tints (exact tokens), gradients, shadows→RN shadow*+elevation, borders,
opacity; padding/margin/gap/absolute offsets (exact px); border-radius (per
corner if it differs); typography (Hanken Grotesk / Spectral serif / JetBrains
mono — match the face, weight, size, lineHeight, letterSpacing, transform);
sizes/icons/dots/hit-areas; **every state** (empty/loading/error/selected/
disabled/pressed); CSS-drawn glyphs (match the construction).

## Reuse, don't reinvent
- Animations already exist: import from `app/src/components/anim`
  (Entrance/PulseDot/PulseView/Ring/SheetUp/PressableScale/AnimatedToggle/…).
  Do NOT create new anim files. Do NOT edit `app/src/theme` (tokens already
  match) or the anim module or other agents' screens.
- Only touch YOUR assigned screens + components only you own.

## Setup (isolated worktree has no node_modules)
`cd app && npm ci` (or `npm install`) before tsc/tests. Do NOT symlink
node_modules — it self-references and ELOOPs.

## Verify + deliver
- `cd app && npx tsc --noEmit` clean; `npm test` green (adjust/add RNTL tests;
  animations are hard to assert — at least assert the element/state renders).
- `npx eslint <your files>` adds zero new errors (the repo uses
  `react-hooks/refs`: hold Animated values in lazy `useState(() => new
  Animated.Value())`, never `useRef().current` read in render).
- Small atomic conventional commits on your worktree branch. **Do NOT merge.**
- Write `design/DESIGN_TODO3_<area>.md`: every diff found (visual + state) as a
  checklist, marked done, plus any deliberate deviation with its reason.
- Report: branch name, TODO status, deviations, and which states you could not
  fully verify (I do final emulator screenshot verification at consolidation).

## Out of scope for Track A (do NOT build these — they are backend-gated, Track B)
Reactions, Reply/quote, Forward, per-message ✓✓ status, Location attach,
missed-call events, the SMS channel backend. If your screen shows one, leave a
clear TODO marker rather than faking it. (Conversation: you MAY build the
Edit/Delete/Copy actions since those are backend-ready, but the reaction row +
Reply/Forward wait for Track B — structure the sheet so they slot in later.)
