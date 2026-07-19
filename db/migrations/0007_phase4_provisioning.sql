-- 0007_phase4_provisioning.sql
-- SPEC.md section 15 Phase 4: session-to-worker registry (QR
-- onboarding) and per-tenant rate limits.

-- Baileys generates a short-lived QR string on connection.update
-- whenever there is no existing linked session - stored in plaintext
-- (unlike auth_state_enc) since it is displayed on screen for a human
-- to scan, not a credential. Overwritten on every rotation; cleared
-- once the session reaches 'linked'.
ALTER TABLE wa_sessions ADD COLUMN qr_code text;

-- Fixed-window per-tenant rate limiting (section 15 Phase 4). One row
-- per tenant per window; api increments and checks it before
-- executing the handful of routes that actually cost money or could
-- be abused (manual sends, media uploads) - not every route, since
-- resolving tenant identity ahead of dispatch for a blanket check
-- would need a larger router refactor for marginal benefit on a
-- system with no real traffic yet. No RLS: always accessed with a
-- tenant_id already resolved from the caller's own Cognito token.
CREATE TABLE rate_limit_counters (
  tenant_id     uuid NOT NULL REFERENCES tenants,
  action        text NOT NULL,
  window_start  timestamptz NOT NULL,
  request_count int NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, action, window_start)
);
