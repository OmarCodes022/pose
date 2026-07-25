# Design reconciliation — Settings + sub-screens

Design source: `posé - AI Receptionist.html` (screen keys `settings`,
`behavior`, `applang`, `rules`, `address`, `privacy`, `sms`).

## Settings home (`SettingsScreen.tsx`)
- [x] Verified home matches latest design pixel-for-pixel (eyebrow + serif
  title, profile card, app-language row, kill-switch card, "Your studio"
  and "Connection & data" grouped rows with the exact CSS-drawn icons,
  chevrons, dividers at 62px, sign-out). No change needed.
- GAP (kept honest): design home SMS row shows a blue "Active" status dot;
  the app has no SMS backend, so the row keeps its neutral sub-label
  ("Dedicated line & session") instead of faking an active channel.

## AI & languages (`TenantSettingsScreen.tsx` — `behavior`)
- [x] Tone was a read-only value row; design is a 3-chip segmented picker
  (Warm / Neutral / Direct), active = sage-dim bg + sage border + sage text.
  Now interactive and persists `ai_personality.tone`.
- [x] Message length was a read-only value row; design is a 3-chip picker
  (Short / Medium / Detailed) + a hint line that changes per selection.
  Now interactive, persists `ai_personality.length`, hint wired.
- [x] Personality block structure matches design (13/15/14 padding, 14px/500
  labels with 10px gap, hint 11.5px t3).
- [x] Languages list + Default badge already matched — unchanged.

## App language (`AppLanguageScreen.tsx` — `applang`)
- [x] Selected row now gets the sage-dim background highlight (design `rowBg`).
- [x] Sub-copy, checkmark colour, row padding already matched.

## Booking rules (`RulesScreen.tsx` — `rules`)
- [x] "If you don't answer in time" segmented control now uses the shared
  `SegmentedControl` (track variant), matching design radii/colours.
- Editable number/quiet-hours inputs are an app enhancement over the static
  prototype (preserved wiring per briefing); styled to match field tokens.

## Address & access (`AddressScreen.tsx` — `address`)
- [x] Field radius corrected to 12px, share card padding to 14/15 per design.
- Fields are editable (preserved wiring) vs the prototype's static display.

## Data & privacy (`DataPrivacyScreen.tsx` — `privacy`)
- [x] EU/RGPD note, retention row, export/delete already match design.
- Type-to-confirm delete flow preserved (briefing calls it out) — a
  functional expansion of the prototype's single "Delete everything" row.

## SMS (`SmsSettingsScreen.tsx` — `sms`)
- [x] Design shows an "Active" dedicated-line state; app has no SMS backend,
  so it renders the honest "Not connected yet" state with the same blue
  icon/serif headline/note layout. Gap noted, not faked.

## Shared
- [x] New `components/SegmentedControl.tsx` (chip + track variants) used by
  the behavior and rules screens.
</content>
</invoke>
