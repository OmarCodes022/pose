# db/

Postgres 16 schema for the platform (SPEC.md §12).

- `migrations/0001_init.sql` - full schema: tenants, catalog, flow, people/conversations, bookings, drafts, audit log. Every tenant-scoped table has RLS enabled with a `tenant_isolation` policy keyed on `current_setting('app.tenant_id')` (§8.2). `tenants` itself and `schema_migrations` (created by the runner) are the only tables without it.
- `apply_migrations.py` - applies pending `*.sql` files in order, tracked in a `schema_migrations` table. No framework; the schema changes rarely enough that this is simpler than adopting Alembic.

## Usage

```
DATABASE_URL=postgres://user:pass@host:5432/dbname python3 apply_migrations.py --env dev
```

In deployed environments `DATABASE_URL` should be assembled from `/app/{env}/db/...` SSM parameters (§8.3), not hardcoded.

## RLS session variable

Every connection must run `SET LOCAL app.tenant_id = '<uuid>'` before touching tenant-scoped tables, or RLS blocks all rows. See `services/shared/src/shared/db.py` for the `tenant_scope()` helper that does this.
