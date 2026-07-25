# DESIGN_TODO — Customer sheet screen

Reconciling `CustomerSheetScreen.tsx` + `BookingHistoryList.tsx` against the
latest posé design (`screen==='customer'`, template `pose.dc.html` lines
896-960; state builder lines 1856-1870).

## Header / profile
- [x] Header back button: `line-height:0; padding-bottom:3px` (design), size 27px sage. Title 17px/700.
- [x] Profile block padding `22px 18px 4px`, centered. Avatar 82x82 round, Spectral 32/500.
- [x] Name Spectral 25/500 `margin-top:12`.
- [x] Add **role line** under name: 12.5px t3 `margin-top:2` (design `cust.role`). GAP: no `role` field in API — render `vip_note` short line if present, else omit.
- [x] Phone: mono 13.5px t2 `margin-top:8`.
- [x] Add **meta line**: 12px t3 `margin-top:5` (design `lang · client since <date>`). GAP: no `lang`/`since` in API — omit (see gaps).

## Blocked note
- [x] margin `14px 18px 0` (was `18`), radius 13, bg rgba(229,143,130,.12), border rgba(229,143,130,.3), dot 8px danger, text 12.5px t2 line-height 1.45.

## Action row
- [x] padding `18px 18px 4px`, gap 9, buttons padding `13px 0`, radius 14, bg s1 border line. Icons + labels per design (Call sage, Chat blue, Block danger/t2).

## Stat tiles
- [x] padding `14px 18px 4px`, gap 8, radius 13. Value Spectral 22/500 (total tx, done sage, no danger, cancel t2). Label 10/700 `.03em` uppercase t3.

## Tags (was static; design is EDITABLE)
- [x] Always render section (design always shows it, with add input).
- [x] Chip: clay text/bg, border rgba(221,165,136,.25), padding `6px 8px 6px 11px`, radius 9, with **✕ remove button** (clay, opacity .7). Wire to `updateCustomer({ tags })`.
- [x] Add-tag input: dashed line2 border, field bg, radius 9, `+` button 22x22 radius 7 clay-dim. Wire to `updateCustomer({ tags })`. Placeholder "Add tag".

## Notes (was static Text; design is EDITABLE textarea)
- [x] Always render section. TextInput multiline, min-height 74, field bg, border line2, radius 13, 13.5px t2, placeholder "Add a private note…". Wire to `updateCustomer({ notes })` on blur.

## VIP note
- [x] Design's customer screen has NO explicit VIP element, but API has `vip_note` and briefing asks to match it. Render it (when present) in the design's `role` slot under the name.

## History list (BookingHistoryList)
- [x] Row padding `12px 14px`, radius 13, bg s1 border line, gap 12.
- [x] Left: svc 14/600 tx, date 12px t3 `margin-top:1`.
- [x] Right column (`text-align:right`): price 13/600 t2 **then** status pill below (`margin-top:3`). Pill radius 6, padding `2px 7px`, 10/700 `.03em` uppercase.
- [x] Status color map matches design `stC` (completed=sage, upcoming=amber, noshow=danger, cancelled=t3).
- [x] Empty-state italic t3.

## Gaps (data the API does not provide — not faked)
- **role** (`Régulier · Paris 11e`): no equivalent field. Using `vip_note` in that slot when present; otherwise omitted.
- **meta line** (`FR · client since mars 2023`): no `lang`/`since` fields on `CustomerDetail`. Omitted.
- **booking price** (`70 €`): `CustomerBooking` has no price/amount field. Right column renders the status pill only; price omitted. Layout kept design-accurate so price can drop in later.
</content>
