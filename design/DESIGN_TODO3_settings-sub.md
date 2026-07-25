# DESIGN_TODO3 — Settings sub-screens (Track A design parity)

Area: **AI & languages (behavior)** + **Address & access** + **App language**
+ **Data & privacy**.

Files owned:
- `app/src/screens/TenantSettingsScreen.tsx` (AI & languages / `isBehavior`)
- `app/src/screens/AddressScreen.tsx` (`isAddress`)
- `app/src/screens/AppLanguageScreen.tsx` (`isApplang`)
- `app/src/screens/DataPrivacyScreen.tsx` (`isPrivacy`)

Reference screenshots matched:
`design/reference/{behavior,address,applang,privacy}-01-default.jpg`.
CSS source cross-checked: `design/pose.dc.latest.html` (`:root` tokens +
each `sc-if` screen block).

## Verdict
Three of the four screens were already at pixel parity with the fresh
reference (a prior pass matched them and the tokens still line up). The one
genuine drift was **Data & privacy**, plus a pre-existing lint error and a
sub-pixel font on **Address**. All fixed below.

## AI & languages (`isBehavior`) — parity confirmed, no code change
- [x] Back header, "LANGUAGES THE AI SPEAKS" label + sub, grouped card of
  language rows (30x30 sage-dim code chip r9, semibold name, DEFAULT badge
  sage-dim r7) — matches source exactly.
- [x] "AI PERSONALITY": Tone (Warm/Neutral/Direct) + Message length
  (Short/Medium/Detailed) segmented chips via `SegmentedControl` chip
  variant — active bg `sage-dim`, border `rgba(168,198,160,.45)`, text
  `sage`; inactive bg `field`, border `line2`, text `t2`; 7px gap; 9/4
  padding; r10. Byte-identical to `toneOpts`/`lengthOpts` in source.
- [x] Length helper line under Message length (`t3`, 11.5px) — present.
- [x] `Use "tu" (informal)` + `Occasional emoji` toggle rows via
  `AnimatedToggle` (46x27 track, 22px knob) — present.
- [x] Wired to REAL `tenants.ai_personality` (tone/length/tutoiement/emoji)
  and `tenants.languages` + `default_language` via the tenant API; each
  control persists on tap. No mock data.

## Address & access (`isAddress`) — parity confirmed + minor fix
- [x] STUDIO ADDRESS + ACCESS NOTES labelled fields (`field` bg, `line2`
  border, r12) and "Share only after confirmation" toggle card with the
  explainer line — matches source.
- [x] Wired to REAL `tenants.business_address` / `access_info` /
  `share_address_on_confirm`. (Design renders these as static read-only
  divs; the app keeps them as editable `TextInput`s that persist on blur —
  a deliberate, better-than-prototype choice for a real settings screen.)
- [x] ACCESS NOTES field font-size 14.5 -> **14** to match source
  (`font-size:14px` on the access value; studio stays 14.5).
- [x] Replaced a `setState`-inside-`useEffect` server->local sync (which
  tripped `react-hooks/set-state-in-effect`) with the React-recommended
  render-time "adjust state when data changes" pattern. Behaviour is
  identical (adopts server values on load / after save-invalidate) and the
  file is now lint-clean.
- Deviation (accepted): access value colour stays `tx` (not the source's
  `t2`) because it is an editable input — brighter typed text is more
  legible. Purely a legibility choice; label/field chrome match.

## App language (`isApplang`) — parity confirmed, no code change
- [x] Explainer line ("Changes the language of the app for you…") + radio
  list of 5 rows (English/Français/Español/Português/Русский), each with a
  bold native label + muted English sub, selected row bg `sage-dim` + sage
  `✓`. Matches source.
- [x] Wired to REAL `tenants.app_locale`; selecting a row persists the
  choice via the tenant API and the check moves. Selection survives refetch.
- TODO (Track B / B3): this screen only PERSISTS the locale. Actual app
  i18n string-switching (externalising copy + a framework) is not built —
  the app UI stays English regardless of the stored locale. Backend column
  is ready (`app_locale`); the missing piece is the app-side i18n layer.

## Data & privacy (`isPrivacy`) — DRIFT FIXED
Reference default state shows a SINGLE grouped card with three rows:
`Keep conversations for | 12 months`, `Export my data`, and a red
`Delete everything` — and no confirm UI visible. The app instead showed a
separate always-open "danger zone" card with the type-to-confirm input up
front. Fixed to match the reference while preserving the safety gate:
- [x] Collapsed retention + export + delete into ONE grouped card
  (`s1`/`line`, r14, overflow hidden), rows at 14/15 padding with
  `line` dividers — matches source layout.
- [x] `Delete everything` is now a red (`danger`) row inside that card
  (matches reference default state).
- [x] The type-to-confirm gate (explainer + `Business name` input + gated
  confirm button + Cancel) is REVEALED only after tapping the red row, per
  the briefing's "keep any existing type-to-confirm delete gate". Confirm
  button relabelled `Delete everything permanently` to disambiguate from
  the trigger row.
- [x] Gate still enforces exact `business_name` match before enabling the
  confirm button; server re-verifies; sign-out on success; inline errors on
  export/delete failure preserved.
- [x] Tests updated: gate hidden until tapped; confirm disabled until name
  matches; confirm calls `requestDataDeletion` + signs out; delete-failure
  path shows error and does not sign out. 5 privacy tests green.
- TODO (Track B / B3): "Keep conversations for — 12 months" is DISPLAY
  ONLY. No API configures a retention/purge window yet, so it is hardcoded
  and non-interactive (matches the reference, which shows a static value).
  Export/Delete already call real GDPR endpoints in `api/dataPrivacy`; if
  those endpoints are not yet deployed to an env the buttons surface an
  inline error rather than faking success.

## Verification
- `npx tsc --noEmit` — clean.
- `npx jest` on all four screen tests — 19 passed (Animated `act` console
  warnings only, no failures).
- `npx eslint` on the four screens + the privacy test — 0 errors
  (the pre-existing AddressScreen error was fixed, not suppressed).
- States I could NOT fully verify (no emulator here; left for consolidation
  screenshot pass): exact pixel diff of the newly-collapsed privacy card and
  the revealed delete-gate against a device; toggle knob easing on
  behavior/address (uses shared `AnimatedToggle`, unchanged).
