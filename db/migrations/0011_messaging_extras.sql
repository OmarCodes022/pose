-- B1 messaging extras: per-message delivery status, reply/quote, reactions,
-- and a name for availability exceptions. Each backs a design surface the
-- Track A parity pass had to stub because the column/table did not exist.

-- Per-message WhatsApp delivery status for the ✓ / ✓✓ ticks. The Baileys
-- worker learns this from `messages.update` events and reports it back via
-- the existing send-result queue; NULL means unknown/not-yet-sent.
ALTER TABLE messages
  ADD COLUMN status text;   -- 'sent' | 'delivered' | 'read' | 'failed'

-- Reply/quote: the wa_message_id of the message this one quotes. The worker
-- sets Baileys `quoted` on send; the app renders a quote preview.
ALTER TABLE messages
  ADD COLUMN quoted_wa_message_id text;

-- Reactions (❤️👍😊🙏✅😮). WhatsApp semantics: one reaction per (message,
-- actor); re-reacting replaces, empty emoji removes. `actor` is who reacted
-- ('agent' = us/business, 'customer' = them). wa_message_id is the reaction
-- message's own id when we sent it (needed to edit/remove our reaction).
CREATE TABLE message_reactions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants,
  message_id    uuid NOT NULL REFERENCES messages ON DELETE CASCADE,
  actor         text NOT NULL,            -- 'agent' | 'customer'
  emoji         text NOT NULL,
  wa_message_id text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, actor)
);
ALTER TABLE message_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON message_reactions
  USING (tenant_id = current_setting('app.tenant_id')::uuid);
CREATE INDEX idx_message_reactions_message ON message_reactions (tenant_id, message_id);

-- Availability exceptions had no human label; the design's exception cards
-- show a name ("Congés d'été"). Surfaced by the Track A hours agent.
ALTER TABLE availability_exceptions
  ADD COLUMN name text;

-- Note: location messages reuse the existing free-text messages.kind
-- ('location'); no schema change needed. Missed calls are recorded as a
-- messages row with kind='system' + content marker, also needing no new
-- column.
