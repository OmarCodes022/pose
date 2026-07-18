"""Same TEST_DATABASE_URL-gated pattern as agent_runner (see its
conftest.py for the full rationale): tests that need a real Postgres
skip themselves when it is not set.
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
