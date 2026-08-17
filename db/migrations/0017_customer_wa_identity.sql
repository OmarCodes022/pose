-- WhatsApp contact identity for the posé contact avatar + name. The Baileys
-- worker captures three signals per customer from inbound messages and threads
-- them to agent_runner the same way message content flows:
--   photo_url    - the contact's WhatsApp profile-picture URL
--                  (sock.profilePictureUrl); NULL when they have none or hide it.
--   wa_name      - the contact's OWN WhatsApp profile / push name (notify name).
--   contact_name - the name the OWNER saved for the number in their phone's
--                  address book, when WhatsApp's contact sync exposes it
--                  (Baileys Contact.name, as opposed to Contact.notify).
-- The existing customers.display_name stays the MANUAL OVERRIDE the owner sets
-- from the app's rename feature and is never written by the worker. The API
-- resolves the shown name as:
--   display_name -> contact_name -> wa_name -> first_name -> phone_number.
ALTER TABLE customers
  ADD COLUMN photo_url    text,
  ADD COLUMN wa_name      text,
  ADD COLUMN contact_name text;

-- resolve_conversation used to seed display_name with the phone number for a
-- brand-new contact, which polluted the override slot: the number would always
-- "win" the precedence over a real wa_name / contact_name. Clear those
-- auto-seeded numbers so display_name means ONLY a manual override again; the
-- phone number is still the resolver's final fallback, so nothing loses a label.
UPDATE customers SET display_name = NULL WHERE display_name = phone_number;
