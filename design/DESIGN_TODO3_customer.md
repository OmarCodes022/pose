# DESIGN_TODO3 — Customer / Contact (Track A, pass 3)

Reference: `design/reference/customer-01-default.jpg`, `customer-02-history.jpg`.
Design source: `design/pose.dc.latest.html` (`isCustomer`, cust builder ~L1905).
Files owned: `app/src/screens/CustomerSheetScreen.tsx`,
`app/src/components/BookingHistoryList.tsx`.

The screen already matched most of the spec from pass 2 (header/avatar/name,
action row, stats grid, editable tags, editable notes, history pills). This
pass audited every element against the fresh screenshots and fixed the
remaining gaps, using only real backend data.

## Fixed this pass
- [x] **Back glyph** — design `backIcon = android?'←':'‹'`; the app rendered a
  chevron `‹` on all platforms. Now renders `←` on Android (the reference
  platform) and `‹` on iOS, via `Platform.OS`. Sized 23 (arrow) / 27 (chevron).
- [x] **History title = "service · duration"** — design shows `Suédois · 60 min`;
  the app showed the service name only. Duration is now derived from the real
  booking window (`ends_at − starts_at`, rounded to minutes) and appended.
  Null/degenerate windows fall back to the bare name.
- [x] **History date format** — design shows `Aujourd'hui · 15:00` for today and
  a short `2 juil.` otherwise; the app showed a full numeric `dd/mm/yyyy, HH:MM`.
  Now: today → `Today · HH:MM`, else `<day> <short-month>` (locale-aware `Intl`).

## Verified already-correct (no change needed)
- [x] Header: "Contact" title (17px, bold), 1px bottom line, sticky offset.
- [x] Avatar 82px circle, Spectral 32px initials, hashed tint (dim bg + hue text).
- [x] Name (Spectral 25px), role slot (t3 12.5px), phone (JetBrains Mono 13.5px,
  letterSpacing .02em → 0.27).
- [x] Blocked banner (danger dot + note copy, danger-tinted card) gated on
  `customers.blocked`.
- [x] Action row: Call (tel:), Open chat, Block/Unblock — CSS-drawn glyphs match
  (rounded-square phone, chat bubble, slashed circle); Block wired to
  `customers.blocked` via `updateCustomer`.
- [x] Stats grid TOTAL/DONE/NO-SHOWS/CANCELLED derived from real counts
  (Done=visit_count, No-shows=no_show_count, Cancelled=expired_count,
  Total=sum), Spectral 22px numerals with the design's per-tile colors.
- [x] Tags: clay chips with inline ✕ + dashed "Add tag +" field, wired to real
  `customers.tags` (optimistic + PATCH).
- [x] Private notes: multiline field persisted on blur to `customers.notes`.
- [x] History status pills: real booking `state` → design's four buckets
  (Completed/Upcoming/No-show/Cancelled) with matching color+bg tokens; empty
  state "No past visits yet".

## Deliberate deviations (backend-gated — not fabricated)
- [ ] **Meta line "FR · client since mars 2023"** (`cust.metaLine =
  lang · client since <since>`) is NOT rendered. The `/customers/{id}` payload
  exposes no per-customer language and no customer `created_at`/"since" field
  (`services/api/src/api/customer_routes.py` returns id/name/phone/tags/notes/
  vip_note/blocked/counts/bookings only). Rendering it would require fabricating
  data or a backend change (out of Track A scope). Left out intentionally.
  → TODO(backend): expose customer locale + created-at, then add the metaLine.
- [ ] **History price ("70 €")** — `CustomerBooking` carries no price
  (route selects only id/labels/starts_at/ends_at/state; `bookings` has no
  amount column exposed). The right column keeps the status pill only; the
  layout already reserves the price slot. Not fabricated.
  → TODO(backend): expose booking price, then render it above the pill.
- Role slot maps to the real `vip_note` column (design's fixture "Régulier ·
  Paris 11e" is not a real API field); shown only when set. Kept from pass 2.

## Verification
- `npx tsc --noEmit` — clean.
- `npm test` (BookingHistoryList + CustomerSheetScreen) — 15 passed.
- `npx eslint` on both source files + tests — no new errors.
- States I could NOT verify on-device (left for consolidation emulator pass):
  live rendering of the Android `←` glyph, and the today-vs-past date branch
  against real bookings.
