# DESIGN_TODO3 — Services + Service Edit (Track A)

Reference screenshots:
- `design/reference/services-01-default.jpg`
- `design/reference/serviceedit-01-default.jpg`
Design source: `design/pose.dc.latest.html` (`isServices` L616, `isServiceEdit` L638).

## ServicesScreen.tsx

- [x] Row layout (44×44 tinted tile + 14px hue dot, name 15.5/600 ls .01em,
      "duration · price" meta 13/t2, uppercase ACTIVE/INACTIVE tag) — already
      matched the design; verified token-for-token, left unchanged.
- [x] Active tag colour = `sage`, inactive = `t3`; inactive row opacity `.55`.
      Design `activeColor: sv.active?'var(--sage)':'var(--t3)'`, `rowOpacity`
      `.55`. Already correct (the sage reads muted against the dark row in the
      JPG but the token is sage). Left unchanged.
- [x] "+ Add service" (transparent bg, 1.5px `line2` border, radius 13, sage
      label) — already matched. Left unchanged.
- [x] **Header back glyph** — design uses `backIcon: android?'←':'‹'`; the
      reference frames are Android and show a left arrow `←`. App was
      hard-coded to the chevron `‹`. Now `Platform.OS === 'android' ? '←' : '‹'`.
      NOTE: `Header` is exported from this file and reused by every sub-screen,
      so this fixes the back glyph app-wide on Android (intended, design-faithful).

## ServiceEditScreen.tsx

- [x] **NAME & DESCRIPTION language model** — design shows a single Name field +
      single Description field with a per-language `[FR]` badge beside the
      section label (clay text on clay-dim pill, 10/700, radius 6, pad 2×7).
      The app had an INVENTED multi-row UI (a `lang` text input + Remove button
      per language + "+ Add language"). REMOVED it. Added `LanguageBadge`: shows
      the current language uppercase and, when >1 language is configured, cycles
      to the next on tap. Editing writes into that language's name/desc.
- [x] Languages come from REAL data: `tenant.languages` (+ `default_language`
      first) unioned with any language the service already has a label for, so
      existing labels are never hidden. Falls back to service label keys, then
      `fr`. Wired via a new `fetchTenantSettings` query.
- [x] **Duration / Buffer / Price row** — design is ONE row of three fields.
      App had Duration+Buffer on row 1 and Price min + "Price max" on row 2.
      Collapsed to the single 3-column row from the design.
- [x] Name field 14.5; Description + AI-notes fields 13.5/t2, line-height 19,
      min-height 52, top-aligned multiline. Field chrome (`field` bg, `line2`
      border, radius 11, pad 11×13) matches design.
- [x] Header Save (14/700 sage) + bottom sage Save button (`#141310` label via
      `colors.bg`, 14.5/700) — both present, matched.
- [x] Active toggle row (`s1` bg, `line` border, radius 13, 46×27 pill toggle,
      sage track / white knob) — matched. Shown in edit mode only.

## Deliberate deviations

- **`price_max` not surfaced.** The design's edit screen has a single PRICE
  field, but the schema (and the Services list, e.g. "130–160 €") supports a
  range via `price_min`/`price_max`. To match the design without destroying
  data, the form edits only `price_min` and OMITS `price_max` from the update
  payload, so any existing range is preserved (PATCH leaves it untouched). New
  services get a single price. If a range-edit UI is wanted later, it is a
  separate design decision. (Marked here rather than faking a hidden field.)
- **Active toggle is edit-only.** `ServiceCreateInput` has no `active` field
  (new services are active server-side), so the toggle would be a no-op on
  create. The reference is the edit state (toggle present); create hides it.
  Kept the app's existing behaviour.

## Could not fully verify (needs emulator)

- Exact vertical centring of the Android `←` glyph in the 34×34 header hit-area
  (used `marginTop: -1` on Android vs `-3` for the iOS chevron; confirm on device).
- Live language-badge cycling with a real multi-language tenant.
