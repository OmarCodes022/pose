-- Editable studio profile: the provider's professional role (e.g.
-- "Massage therapist") and city (e.g. "Paris"), surfaced on the posé
-- Settings profile card. Both nullable text so an unconfigured tenant
-- simply shows no role/city rather than a hardcoded placeholder.
ALTER TABLE tenants
  ADD COLUMN role text,
  ADD COLUMN city text;
