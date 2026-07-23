-- Business address + arrival instructions, and whether the AI should
-- share them with a customer when a booking is confirmed. Surfaced in
-- the posé "Address" settings screen. Nullable text so an unconfigured
-- tenant simply has no address to share; the toggle defaults off so we
-- never leak a location before the provider opts in.
ALTER TABLE tenants
  ADD COLUMN business_address        text,
  ADD COLUMN access_info             text,
  ADD COLUMN share_address_on_confirm boolean NOT NULL DEFAULT false;
