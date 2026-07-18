#!/usr/bin/env python3
"""Apply db/migrations/*.sql in order, tracked in schema_migrations.

No migration framework: the schema is spec-driven (SPEC.md §12) and
changes infrequently enough that plain numbered SQL files plus a
tracking table are enough.

Connects via DATABASE_URL (postgres://...). In deployed environments
this should be a value pulled from SSM at /app/{env}/db/... (§8.3);
this script itself stays environment-agnostic and just reads the URL
it's given.
"""
import argparse
import os
import sys
from pathlib import Path

import psycopg

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def applied_migrations(conn: psycopg.Connection) -> set[str]:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations "
        "(filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
    )
    rows = conn.execute("SELECT filename FROM schema_migrations").fetchall()
    return {row[0] for row in rows}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=os.environ.get("APP_ENV", "dev"))
    parser.add_argument(
        "--database-url", default=os.environ.get("DATABASE_URL"),
        help="postgres://... ; defaults to $DATABASE_URL",
    )
    args = parser.parse_args()

    if not args.database_url:
        print("DATABASE_URL not set (and no --database-url given)", file=sys.stderr)
        return 1

    files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    if not files:
        print(f"No migration files found in {MIGRATIONS_DIR}", file=sys.stderr)
        return 1

    with psycopg.connect(args.database_url, autocommit=False) as conn:
        already = applied_migrations(conn)
        conn.commit()

        pending = [f for f in files if f.name not in already]
        if not pending:
            print(f"[{args.env}] up to date, {len(files)} migration(s) already applied")
            return 0

        for f in pending:
            print(f"[{args.env}] applying {f.name}")
            with conn.transaction():
                conn.execute(f.read_text())
                conn.execute(
                    "INSERT INTO schema_migrations (filename) VALUES (%s)", (f.name,)
                )
        print(f"[{args.env}] applied {len(pending)} migration(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
