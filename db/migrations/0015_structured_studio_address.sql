-- Studio address becomes structured and single-source (design
-- ADDRESS_CHANGE.md). The single free-text business_address / access_info
-- pair is replaced by four fields; nothing else in the app stores an
-- address. Non-destructive: the old columns are backfilled-from, kept for
-- rollback, and dropped in a later migration once nothing reads them.
ALTER TABLE tenants
  ADD COLUMN addr_street     text,
  ADD COLUMN addr_city       text,
  ADD COLUMN addr_zip        text,
  ADD COLUMN addr_access_txt text;

-- Seed the new fields from the old ones. The street carries the whole old
-- one-line address; city/zip stay null so the tightened gate (street AND
-- city) correctly reads a legacy single-line address as incomplete until
-- the provider fills in the city.
UPDATE tenants SET addr_street = business_address WHERE business_address IS NOT NULL;
UPDATE tenants SET addr_access_txt = access_info WHERE access_info IS NOT NULL;

-- Each booking snapshots the address it was confirmed with, so moving
-- studio never rewrites history (ADDRESS_CHANGE.md section 7). Null means
-- "use the current studio address".
ALTER TABLE bookings ADD COLUMN addr text;

-- The provider profile no longer carries a city: it was decorative and
-- unsourced (ADDRESS_CHANGE.md section 1). role stays.
ALTER TABLE tenants DROP COLUMN IF EXISTS city;
