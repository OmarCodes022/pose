-- 0004_ai_kill_switch.sql
-- SPEC.md section 10.1: "Global AI kill switch (all conversations)".
-- The per-conversation toggle already exists (conversations.ai_status,
-- section 10.2 takeover); this is the tenant-wide emergency override
-- that suppresses agent-runner's inbound auto-reply everywhere at
-- once, regardless of each conversation's own ai_status.

ALTER TABLE tenants ADD COLUMN ai_globally_paused boolean NOT NULL DEFAULT false;
