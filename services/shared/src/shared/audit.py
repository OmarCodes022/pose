"""Audit log writes (SPEC.md section 8.4/15 Phase 5: "every
destructive action - booking changes, deletions, takeovers,
approvals - recorded with actor, timestamp, before/after"). The
audit_log table has existed since the original schema (migration
0001) but nothing ever wrote to it - this is the one write path,
used by every service that performs one of those actions.

Callers are expected to already be inside a tenant_scope block, same
as every other write against a tenant-scoped table.
"""
from __future__ import annotations

from typing import Any, Literal

import psycopg
from psycopg.types.json import Jsonb

Actor = Literal["provider", "agent", "system"]


def write_audit_log(
    conn: psycopg.Connection,
    tenant_id: str,
    actor: Actor,
    action: str,
    entity: str,
    entity_id: str | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    conn.execute(
        "INSERT INTO audit_log (id, tenant_id, actor, action, entity, entity_id, before, after) "
        "VALUES (gen_random_uuid(), %s, %s, %s, %s, %s, %s, %s)",
        (
            tenant_id,
            actor,
            action,
            entity,
            entity_id,
            Jsonb(before) if before is not None else None,
            Jsonb(after) if after is not None else None,
        ),
    )
