-- 0005_message_deleted_at.sql
-- SPEC.md section 10.2: "Edit / delete own sent messages (transport
-- permitting)". Edits overwrite messages.content in place (matching
-- WhatsApp's own product behavior - no version history requirement
-- here); deletes are soft, marked with deleted_at rather than a real
-- row delete, so the conversation history stays intact locally even
-- once the WhatsApp-side copy is gone.

ALTER TABLE messages ADD COLUMN deleted_at timestamptz;
