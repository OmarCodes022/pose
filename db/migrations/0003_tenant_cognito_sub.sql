-- 0003_tenant_cognito_sub.sql
-- Maps an authenticated Cognito user to their tenant (SPEC.md section
-- 1: "one provider = one tenant"). Section 12's original schema never
-- specified how the app-authenticated request resolves to a tenant_id -
-- this is what the api service's request auth looks up before ever
-- trusting anything else in the request.

ALTER TABLE tenants ADD COLUMN cognito_sub text UNIQUE;
