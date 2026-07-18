-- 0002_push_tokens.sql
-- Device push tokens for provider-facing notifications (SPEC.md §13).
-- §12's original schema has no home for these; notifier needs
-- somewhere to read a tenant's registered devices from.

CREATE TABLE push_tokens (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants,
  expo_push_token  text NOT NULL,
  platform         text NOT NULL,   -- 'ios'|'android'
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, expo_push_token)
);
CREATE TRIGGER trg_push_tokens_updated_at BEFORE UPDATE ON push_tokens
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE push_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_tokens
  USING (tenant_id = current_setting('app.tenant_id')::uuid);
