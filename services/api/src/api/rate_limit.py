"""Per-tenant rate limiting (SPEC.md section 15 Phase 4). A fixed
window counter in rate_limit_counters, applied only at the handful of
routes that actually cost money or could be abused (manual sends,
media uploads) rather than every route - resolving tenant identity
ahead of dispatch for a blanket check would need a larger router
refactor for marginal benefit on a system with no real traffic yet.
"""
from __future__ import annotations

from datetime import datetime, timezone

import psycopg


def _window_start(window_seconds: int) -> datetime:
    now = datetime.now(timezone.utc)
    epoch = int(now.timestamp())
    floored = epoch - (epoch % window_seconds)
    return datetime.fromtimestamp(floored, tz=timezone.utc)


def check_and_increment(conn: psycopg.Connection, tenant_id: str, action: str, *, limit: int, window_seconds: int = 60) -> bool:
    """Returns True if this request is within the limit (and has been
    counted), False if the limit is already exceeded (also counted -
    a caller retrying past the limit does not get free extra checks).
    """
    window_start = _window_start(window_seconds)
    row = conn.execute(
        "INSERT INTO rate_limit_counters (tenant_id, action, window_start, request_count) VALUES (%s, %s, %s, 1) "
        "ON CONFLICT (tenant_id, action, window_start) DO UPDATE SET request_count = rate_limit_counters.request_count + 1 "
        "RETURNING request_count",
        (tenant_id, action, window_start),
    ).fetchone()
    return row[0] <= limit
