-- 0001_init.sql
-- Full schema per SPEC.md §12, plus RLS policies per §8.2 and
-- created_at/updated_at on every table per §12's preamble.
-- Postgres 16. gen_random_uuid() is built into core since PG13, no extension needed.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Tenancy ------------------------------------------------------------
CREATE TABLE tenants (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name             text NOT NULL,
  owner_name                text,
  app_locale                text NOT NULL DEFAULT 'fr',
  languages                 jsonb NOT NULL,      -- ["fr","pt-BR","es"]
  default_language          text NOT NULL,
  timezone                  text NOT NULL,
  confirmation_window_min   int  NOT NULL DEFAULT 45,
  approval_timeout_min      int  NOT NULL DEFAULT 15,
  approval_timeout_behavior text NOT NULL DEFAULT 'hold',   -- 'hold'|'auto_approve'
  overbook_ratio            int  NOT NULL DEFAULT 2,
  quiet_hours               jsonb,               -- {"start":"22:00","end":"08:00"}
  ai_personality            jsonb,               -- guided fields: tone, tutoiement, length, emoji
  transport                 text NOT NULL DEFAULT 'baileys', -- 'baileys'|'meta_cloud'
  status                    text NOT NULL DEFAULT 'active',
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_tenants_updated_at BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE wa_sessions (
  tenant_id       uuid PRIMARY KEY REFERENCES tenants,
  phone_number    text,                -- E.164 once known
  auth_state_enc  bytea,               -- KMS-encrypted Baileys auth
  worker_task_id  text,                -- session→container pinning
  status          text NOT NULL,       -- 'linked'|'connecting'|'disconnected'|'banned'
  last_seen_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_wa_sessions_updated_at BEFORE UPDATE ON wa_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE wa_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON wa_sessions
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- Catalog ------------------------------------------------------------
CREATE TABLE services (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants,
  labels       jsonb NOT NULL,   -- {"fr":{"name":"Massage suédois","desc":"..."},"es":{...}}
  duration_min int  NOT NULL,
  buffer_min   int  NOT NULL DEFAULT 0,
  price_min    numeric,
  price_max    numeric,          -- equal to price_min for fixed price
  ai_notes     text,
  active       boolean NOT NULL DEFAULT true,
  sort_order   int,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_services_updated_at BEFORE UPDATE ON services
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON services
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

CREATE TABLE availability_rules (      -- weekly template
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants,
  weekday    smallint NOT NULL,        -- 0=Mon .. 6=Sun
  start_time time NOT NULL,
  end_time   time NOT NULL,
  service_id uuid REFERENCES services, -- NULL = applies to all services
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_availability_rules_updated_at BEFORE UPDATE ON availability_rules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE availability_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON availability_rules
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

CREATE TABLE availability_exceptions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants,
  date_from  date NOT NULL,
  date_to    date NOT NULL,
  kind       text NOT NULL,            -- 'closed'|'modified'
  intervals  jsonb,                    -- for 'modified': [{"start":"10:00","end":"14:00"}]
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_availability_exceptions_updated_at BEFORE UPDATE ON availability_exceptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE availability_exceptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON availability_exceptions
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- Flow ---------------------------------------------------------------
CREATE TABLE flow_steps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants,
  "order"       int  NOT NULL,
  key           text NOT NULL,   -- greeting|propose_services|lock_service|schedule|collect_details|confirmation_notice|custom
  goal          text,
  instructions  jsonb,           -- per language
  required      boolean NOT NULL DEFAULT true,
  data_captured jsonb,           -- ["service_id","datetime"] etc.
  enabled       boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_flow_steps_updated_at BEFORE UPDATE ON flow_steps
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE flow_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON flow_steps
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- People & conversations ----------------------------------------------
CREATE TABLE customers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants,
  phone_number  text NOT NULL,
  display_name  text,
  first_name    text,
  tags          jsonb DEFAULT '[]',
  notes         text,
  blocked       boolean NOT NULL DEFAULT false,
  vip_note      text,                       -- injected into agent context
  no_show_count int NOT NULL DEFAULT 0,
  expired_count int NOT NULL DEFAULT 0,
  visit_count   int NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, phone_number)
);
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customers
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

CREATE TABLE conversations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants,
  customer_id     uuid NOT NULL REFERENCES customers,
  active_language text NOT NULL,
  ai_status       text NOT NULL DEFAULT 'auto',  -- 'auto'|'paused'|'manual'
  current_step    text,
  completed_steps jsonb DEFAULT '[]',
  captured_data   jsonb DEFAULT '{}',
  summary         text,                          -- compressed older history
  last_message_at timestamptz,
  unread_count    int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_conversations_updated_at BEFORE UPDATE ON conversations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON conversations
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants,
  conversation_id uuid NOT NULL REFERENCES conversations,
  wa_message_id   text,                 -- UNIQUE (tenant_id, wa_message_id) for dedup
  author          text NOT NULL,        -- 'customer'|'agent'|'provider'
  kind            text NOT NULL,        -- 'text'|'image'|'audio'|'document'|'system'
  content         text,
  media_s3_key    text,
  language        text,
  edited          boolean DEFAULT false,
  deleted         boolean DEFAULT false,
  sent_at         timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX messages_dedup ON messages(tenant_id, wa_message_id)
  WHERE wa_message_id IS NOT NULL;
CREATE TRIGGER trg_messages_updated_at BEFORE UPDATE ON messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON messages
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- Bookings -----------------------------------------------------------
CREATE TABLE bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants,
  customer_id     uuid NOT NULL REFERENCES customers,
  service_id      uuid NOT NULL REFERENCES services,
  conversation_id uuid REFERENCES conversations,
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,     -- starts_at + duration + buffer
  state           text NOT NULL,            -- tentative|awaiting_customer_confirmation|
                                             -- confirmation_pending_approval|confirmed|
                                             -- rescheduled_pending|cancelled|cancelled_manual|
                                             -- expired|completed|no_show
  state_history   jsonb DEFAULT '[]',       -- [{state, at, actor}]
  created_by      text NOT NULL,            -- 'agent'|'provider'
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bookings_sweep ON bookings(tenant_id, state, starts_at);
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bookings
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- Drafts / approvals --------------------------------------------------
CREATE TABLE drafts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants,
  conversation_id uuid NOT NULL REFERENCES conversations,
  booking_id      uuid REFERENCES bookings,
  purpose         text NOT NULL,     -- 'confirm_approve'|'confirm_reject'|'propose_time'|'language_gate'|'other'
  path_chosen     text,              -- 'approve'|'reject'|'propose'
  versions        jsonb NOT NULL,    -- [{text, source:'generated'|'regenerated'|'edited', instruction?, at}]
  final_text      text,
  status          text NOT NULL,     -- 'pending_approval'|'sent'|'discarded'|'timed_out'
  resolved_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_drafts_updated_at BEFORE UPDATE ON drafts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON drafts
  USING (tenant_id = current_setting('app.tenant_id')::uuid);

-- Audit ---------------------------------------------------------------
CREATE TABLE audit_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL,
  actor      text NOT NULL,          -- 'provider'|'agent'|'system'
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  uuid,
  before     jsonb,
  after      jsonb,
  at         timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_audit_log_updated_at BEFORE UPDATE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = current_setting('app.tenant_id')::uuid);
