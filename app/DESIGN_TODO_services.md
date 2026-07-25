# Design reconciliation — Services / ServiceEdit / Hours / Flow

Diffs found against the latest posé design (`posé - AI Receptionist.html`,
screens `services` / `serviceEdit` / `hours` / `flow`). The app was already
a faithful port; remaining gaps are radii, spacing, and exception copy.

## ServicesScreen
- [x] Avatar tile radius is 14 (`radius.xl`); design specifies `13px`.
- [x] "Add service" button radius is 11 (`radius.lg`); design specifies `13px`.

## ServiceEditScreen
- [x] Active-toggle card radius is 14 (`radius.xl`); design specifies `13px`.
- [x] Save button radius is 14 (`radius.xl`); design specifies `13px`.
- [x] Description + AI-notes boxes miss the design's `line-height:1.4`.
- Gap (noted, not faked): design decorates the label with a static clay
  `FR` badge. The app is multi-language (SPEC.md 10.5) with an editable
  per-row language code field, which supersedes the single static badge.

## HoursScreen
- [x] Weekday label `padding-top` is 6; design specifies `4px`.
- [x] Exception card radius is 14 (`radius.xl`); design specifies `13px`.
- [x] "Add exception" dashed button radius is 14; design specifies `13px`.
- [x] Exceptions render raw ISO (`2026-12-25 – 2026-12-25`); design shows a
      friendly range (`25 Dec 2026`). Format the dates.
- Gap (noted, not faked): design shows a human title (e.g. "Conges d'ete")
  above the date range. The availability API has no name field on an
  exception, so the formatted date range is the primary line.

## FlowEditorScreen
- [x] "Add a step" dashed button radius is 14; design specifies `13px`.
- Step card radius already matches design (`14px`). No change.
