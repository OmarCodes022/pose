-- posé Inbox conversation flags + AI-personality pickers.
--
-- conversations: the four per-conversation Inbox overrides from the posé
-- design (pin to top, mute notifications, archive out of the list, and
-- the manual "mark unread" flag). Plain provider-side booleans - nothing
-- here touches WhatsApp or the AI - defaulting off so existing rows keep
-- today's behavior.
--
-- customers.tags / customers.notes already exist since 0001 (tags jsonb
-- default '[]', notes text); the contact-sheet edits reuse them, so no
-- customer columns are added here.
--
-- tenants: tone and msg_len back the "AI & languages" behavior screen's
-- segmented pickers. Value sets come from the posé prototype
-- (tone: 'warm'|'neutral'|'direct', msg_len: 'short'|'medium'|'detailed')
-- and are enforced app-level in tenant_routes.py, same as
-- address_visibility (migration 0013). Defaults mirror the prototype's
-- initial state (warm / short).
ALTER TABLE conversations
  ADD COLUMN pinned        boolean NOT NULL DEFAULT false,
  ADD COLUMN muted         boolean NOT NULL DEFAULT false,
  ADD COLUMN archived      boolean NOT NULL DEFAULT false,
  ADD COLUMN unread_marked boolean NOT NULL DEFAULT false;

ALTER TABLE tenants
  ADD COLUMN tone    text NOT NULL DEFAULT 'warm',
  ADD COLUMN msg_len text NOT NULL DEFAULT 'short';
