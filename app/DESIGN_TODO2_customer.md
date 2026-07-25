# DESIGN TODO2 — Customer sheet (exhaustive detail + animation pass)

Source of truth: `posé - AI Receptionist.html`, `screen==='customer'` markup.
Files owned: `src/screens/CustomerSheetScreen.tsx` (+test),
`src/components/BookingHistoryList.tsx` (+test), shared
`src/components/anim/` helpers (`ScrIn`, `PressScale`).

## Animations (the pass-1 miss)

- [x] Create generic `ScrIn` entrance helper in `src/components/anim/`
      (`opacity 0->1` + `translateY 8->0`, `.3s`, CSS `ease` =
      `Easing.bezier(.25,.1,.25,1)`, native driver, per-index `delay`).
- [x] Create generic `PressScale` press-feedback helper (`transition:.2s`
      -> scale + opacity dip over 200ms on press-in, native driver, full
      Pressable wiring preserved).
- [x] Design wraps the whole customer screen in `animation:scrIn .3s ease`.
      Reproduced as a **staggered** entrance (STEP = 45ms): header (0) ->
      profile (45) -> blocked banner / actions (90) -> the 4 stat tiles
      (135 + 40 each) -> tags (180) -> notes (225) -> history (270).
- [x] Stat tiles cascade in individually (per-tile delay).
- [x] History rows cascade in individually (`index * 45` inside
      `BookingHistoryList`).
- [x] Press feedback on Call / Open chat / Block action buttons.
- [x] Press feedback on tag chip remove (✕) and add (+) controls (the only
      interactive parts of the chips in the design; the chip body has no
      onClick).
- [x] No `pulseGlow` / `ring` / `sheetUp` / `blink` on this screen (design
      applies none here — verified by grepping the customer markup).

## Per-element CSS parity (vs pass-1)

- [x] Header padding `8px 12px 10px` — was `top: insets+6`, now `insets+8`
      + `paddingBottom: 3` on the back button (design `padding-bottom:3px`,
      `line-height:0`); glyph `line-height` 30 -> 27.
- [x] Phone `letter-spacing:.02em` at 13.5px = 0.27px — was 0.3.
- [x] Stat row `padding:14px 18px 4px` — added the missing `paddingBottom:4`.
- [x] Profile avatar 82x82, Spectral 500 32px, name Spectral 500 25px,
      role 12.5 t3, all verified matching.
- [x] Blocked banner `margin:14px 18px 0`, dot 8x8 danger, text 12.5 t2 —
      matches.
- [x] Action buttons: 13px vertical pad, radius 14, s1 bg, line border;
      Call icon 18x18 radius `6/6/6/2` sage, Chat 19x16 blue, Block 18x18
      circle with 45deg bar — matches.
- [x] Stat tiles: radius 13, s1 bg, value Spectral 500 22px (colour per
      bucket), label 10px 700 uppercase `.03em` t3 — matches.
- [x] Tag chip: clay 12.5/600, clayDim bg, border `rgba(221,165,136,.25)`,
      pad `6 8 6 11`, radius 9, ✕ clay .7; add field dashed line2, radius 9,
      input width 88, `+` 22x22 radius 7 clayDim — matches.
- [x] Notes textarea: min-height 74, field bg, line2 border, radius 13,
      pad `12 14`, 13.5 t2, line-height 20 — matches.
- [x] History row: gap 12, pad `12 14`, radius 13, s1/line; svc 14/600,
      date 12 t3; status pill 10px 700 uppercase, tone colour/bg, radius 6,
      pad `2 7` — matches. Empty state italic 13 t3.

## Deliberate deviations

- Design has an extra `metaLine` under the role ("<lang> · client since
  <year>"). The `/customers` API exposes no language / since data, so that
  line is intentionally omitted (preserving wiring; no fabricated data).
- The design is a single scroll container with a `position:sticky` header;
  RN keeps the header as a fixed bar above the `ScrollView` (still wrapped
  in the `ScrIn` entrance). Functionally equivalent on device.
- Header is not literally CSS-sticky (RN pattern), matching the existing
  screen's structure.

## Verification

- `npx tsc --noEmit` — clean.
- `npx eslint` on all touched files — clean.
- `npx jest` (anim + CustomerSheet + BookingHistoryList) — 18 passed.
