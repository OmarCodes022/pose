-- Address privacy model (supersedes the 0009 share_address_on_confirm
-- toggle, which is left in place but no longer drives behavior). Two
-- clear modes:
--   private (default) - the address is sensitive: the AI is NOT given
--     it in chat context, and it is auto-sent to the customer only after
--     a booking's confirmation is approved.
--   public - the address is not sensitive: it is included in the AI's
--     system context so the AI can share it when asked, and it is NOT
--     auto-sent on confirmation.
-- Default 'private' keeps every existing tenant on the safe, non-leaking
-- behavior until they explicitly opt into 'public'.
ALTER TABLE tenants
  ADD COLUMN address_visibility text NOT NULL DEFAULT 'private';
