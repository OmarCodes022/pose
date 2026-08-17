-- Inbox media preview data (issue #10). Two columns the Baileys worker fills
-- from an inbound media message so the conversations list can render a rich
-- preview of the LAST message: a voice note's length ("0:07") and a document's
-- file name. Both NULL for every non-media message (and for the media kind that
-- does not carry them - a document has no duration, audio has no file name).
ALTER TABLE messages
  ADD COLUMN media_duration_sec int,   -- audio / voice-note length in seconds (Baileys audioMessage.seconds)
  ADD COLUMN media_filename     text;  -- document original file name (Baileys documentMessage.fileName)
