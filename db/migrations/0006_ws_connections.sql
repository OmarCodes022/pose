-- 0006_ws_connections.sql
-- SPEC.md section 10: "WebSocket for live inbox/thread updates".
-- Tracks which API Gateway WebSocket connections belong to which
-- tenant so a broadcast (notifier, section 13) knows who to push a
-- live event to.
--
-- No RLS here, unlike every other tenant-scoped table: connection_id
-- is an opaque, globally-unique value assigned by API Gateway itself,
-- never user-supplied, so it carries no cross-tenant guessing risk -
-- same reasoning as the tenants table itself having no RLS. $connect
-- writes a row after independently resolving tenant_id from the
-- caller's own Cognito token (never trusted from the request);
-- $disconnect deletes by connection_id alone, before any tenant_id
-- would even be known.

CREATE TABLE ws_connections (
  connection_id text PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants,
  connected_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ws_connections_tenant_id ON ws_connections(tenant_id);
