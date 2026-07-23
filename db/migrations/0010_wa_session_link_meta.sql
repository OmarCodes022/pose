-- Server-truth timestamps for the WhatsApp link flow.
--
-- pairing_code_created_at: when the current pairing_code was minted, so
-- the app can show its REAL remaining validity instead of a client-side
-- timer that resets to full on every screen mount (which made a long-dead
-- code look permanently fresh).
--
-- link_launched_at: when a worker was last launched for this session.
-- The link cooldown must key off this, not updated_at, because the worker
-- bumps updated_at constantly (every Baileys creds.update writes auth
-- state), which kept the cooldown perpetually "hot" and silently 429'd
-- every legitimate retry.
ALTER TABLE wa_sessions
  ADD COLUMN pairing_code_created_at timestamptz,
  ADD COLUMN link_launched_at        timestamptz;
