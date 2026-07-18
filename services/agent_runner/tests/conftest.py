"""Tests that need a real Postgres (RLS behavior cannot be faked
convincingly) read TEST_DATABASE_URL and skip themselves when it is
not set, so the suite stays green with no external dependency by
default. Point it at a throwaway instance already migrated with
db/migrations/0001_init.sql, connecting as a non-superuser role (RLS
is bypassed for superusers/table owners, so testing as one would prove
nothing about tenant isolation).

Test isolation comes from each test using its own random tenant_id
(see fixture_ids in test_tools_integration.py), not from a rollback:
shared.db.tenant_scope() commits at the end of its own `with` block by
design - that is what makes data written in one tool call visible to
the next one, exactly as it will be across separate Lambda-invocation
tool calls in production. conn.rollback() here is just a safety net
for anything a test executed outside of a tenant_scope block.
"""
import os

import psycopg
import pytest

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture
def db_conn():
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL not set; skipping tests that need a real Postgres")
    conn = psycopg.connect(TEST_DATABASE_URL, autocommit=False)
    yield conn
    conn.rollback()
    conn.close()
