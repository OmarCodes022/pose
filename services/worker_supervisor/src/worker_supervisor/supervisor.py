"""Auto-relaunch policy + guards for a dead Baileys worker (SPEC.md
section 15 Phase 4). Pure decision logic plus one tenant-scoped DB
orchestrator; no boto3 wiring lives here (that is handler.py, the same
split as booking_sweeper's sweep.py vs handler.py).

The API launches one Fargate worker per tenant on demand and records
its task ARN in wa_sessions.worker_task_id. A linked tenant WANTS that
worker alive so its WhatsApp is "always available", but a Fargate task
can die for reasons the API never hears about (the essential container
exits, an OOM kill, a Spot/host reclaim, a failed start). This module
watches ECS Task State Change events and relaunches on an *unexpected*
death only - never fighting a deliberate stop (the API stops the old
worker before every re-link; a redeploy or manual stop looks the same).
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass

import psycopg
from shared.db import tenant_scope

logger = logging.getLogger(__name__)

# Deliberate stops the supervisor must NOT fight. UserInitiated is what
# StopTask emits - exactly the API's stop-before-relaunch (wa-session/
# link), plus any manual or redeploy stop. ServiceSchedulerInitiated is
# ECS's own scheduler acting. Every other stopCode - EssentialContainer
# Exited, TaskFailedToStart, OutOfMemory, SpotInterruption, host reclaim,
# or a missing/unknown code - is treated as an unexpected death we DO
# relaunch, because "always available" errs toward relaunching (the DB
# guards below stop it from ever becoming a storm).
DELIBERATE_STOP_CODES = frozenset({"UserInitiated", "ServiceSchedulerInitiated"})

# A worker is only relaunched for a session that WANTS one. 'disconnected'
# and 'banned' do not: a banned number must not be poked, and a
# deliberately disconnected session should stay down until re-linked.
RELAUNCHABLE_STATUSES = ("linked", "connecting")

# Crash-loop breaker. If a worker was (re)launched within this window,
# something just started one - do not stack another on top. A worker that
# fails immediately on start would otherwise be relaunched on every STOPPED
# event forever; this bounds the blast radius while still recovering a
# worker that ran healthy for a while and then died.
CRASH_LOOP_WINDOW_SECONDS = 90

# Decision outcomes. Only RELAUNCH acts; the rest are logged skip reasons.
RELAUNCH = "relaunch"
SKIP_DELIBERATE = "deliberate_stop"
SKIP_NO_SESSION = "no_session"
SKIP_NOT_RELAUNCHABLE = "status_not_relaunchable"
SKIP_SUPERSEDED = "superseded_task"
SKIP_CRASH_LOOP = "crash_loop_guard"

# How long a session may go without a heartbeat before the supervisor
# treats its worker as dead. The worker beats every 60s (index.ts
# HEARTBEAT_INTERVAL_MS), so this allows five consecutive misses before
# acting: long enough that a slow query or a brief DB blip is never
# mistaken for a wedged worker, short enough that a real outage is
# measured in minutes rather than days.
HEARTBEAT_STALE_SECONDS = 300

# Extra staleness skip reasons for the liveness sweep.
SKIP_FRESH_HEARTBEAT = "heartbeat_fresh"

# Blast-radius guard. One tenant losing its worker is the case this exists
# for; a dozen at once means the query matched something it should not, so
# stop and let a human look rather than launching a fleet. Sized well above
# any plausible real incident for a single-digit-tenant dev stack.
MAX_RELAUNCHES_PER_SWEEP = 3

# tenant_id -> the newly launched task's ARN. Injected so the AWS
# ecs:RunTask wiring stays in handler.py and the decision logic here
# stays unit-testable without boto3 (mirrors api's WorkerLauncher).
Relauncher = Callable[[str], str]

# (tenant_id, task_arn) -> None. Best-effort StopTask for the wedged
# worker the sweep is replacing. Separate from Relauncher so the boto3
# wiring stays in handler.py.
TaskStopper = Callable[[str, str | None], None]


@dataclass
class SessionState:
    """The wa_sessions fields the relaunch decision needs."""

    worker_task_id: str | None
    status: str | None
    # Seconds since the last worker LAUNCH (link_launched_at), or None if
    # never stamped. Keyed off link_launched_at - not updated_at - because
    # the worker rewrites the row on every creds.update (the same reason
    # the API's link cooldown moved to link_launched_at).
    seconds_since_launch: float | None


def should_relaunch(stop_code: str | None) -> bool:
    """True for an unexpected death, False for a deliberate stop. Pure.

    Anything not explicitly deliberate (including a missing stopCode)
    counts as unexpected, so a novel failure code still keeps the tenant's
    WhatsApp available rather than silently leaving the worker dead.
    """
    return stop_code not in DELIBERATE_STOP_CODES


def extract_tenant_id(detail: dict) -> str | None:
    """Pull TENANT_ID out of the stopped task's container overrides.

    The API launches every worker with a per-task containerOverrides env
    entry {name: TENANT_ID, value: <uuid>}; that is echoed back on the
    ECS Task State Change event. Returns None if absent (an unrelated task
    or a malformed event), which the caller logs and ignores.
    """
    for override in detail.get("overrides", {}).get("containerOverrides", []):
        for env in override.get("environment", []):
            if env.get("name") == "TENANT_ID" and env.get("value"):
                return str(env["value"])
    return None


def evaluate_relaunch(
    stop_code: str | None, stopped_task_arn: str | None, session: SessionState | None
) -> str:
    """Pure relaunch decision: returns RELAUNCH or a SKIP_* reason.

    Order matters only for which reason is reported, not correctness -
    every guard must pass to relaunch.
    """
    if not should_relaunch(stop_code):
        return SKIP_DELIBERATE
    if session is None:
        return SKIP_NO_SESSION
    if session.status not in RELAUNCHABLE_STATUSES:
        return SKIP_NOT_RELAUNCHABLE
    # A superseded/old task that was already replaced: the recorded worker
    # is a DIFFERENT (newer) ARN, so relaunching would duplicate a live
    # worker. Only the task that is still the session's current worker may
    # trigger a relaunch.
    if session.worker_task_id != stopped_task_arn:
        return SKIP_SUPERSEDED
    if (
        session.seconds_since_launch is not None
        and session.seconds_since_launch < CRASH_LOOP_WINDOW_SECONDS
    ):
        return SKIP_CRASH_LOOP
    return RELAUNCH


def is_stale(seconds_since_seen: float | None, seconds_since_launch: float | None) -> bool:
    """True when a session that wants a worker has stopped beating. Pure.

    A never-stamped last_seen_at (None) counts as stale only once the
    launch grace period has passed, so a worker still booting - or one
    running an image from before heartbeats existed, whose first beat has
    not landed yet - is not killed out from under itself.
    """
    if seconds_since_launch is not None and seconds_since_launch < HEARTBEAT_STALE_SECONDS:
        return False
    if seconds_since_seen is None:
        return True
    return seconds_since_seen >= HEARTBEAT_STALE_SECONDS


def sweep_stale_sessions(
    conn: psycopg.Connection, relaunch: Relauncher, stop_task: TaskStopper
) -> list[dict]:
    """Relaunch the worker for every session whose heartbeat has gone stale.

    The gap this closes: the STOPPED-event path only ever fires for a task
    that DIED. A worker that hangs - process up, ECS task RUNNING, socket
    never reconnected - emits no event at all, so the tenant's WhatsApp
    goes quietly dark and nothing notices. Observed in dev: a 503 close
    whose reconnect never completed left the session at 'connecting' for
    three days with the task still RUNNING.

    Tenant enumeration then per-tenant tenant_scope mirrors
    booking_sweeper.sweep_all_tenants, so every read stays inside RLS.
    """
    results: list[dict] = []
    tenant_ids = [row[0] for row in conn.execute("SELECT id FROM tenants WHERE status = 'active'").fetchall()]

    for raw_tenant_id in tenant_ids:
        tenant_id = str(raw_tenant_id)
        with tenant_scope(conn, tenant_id):
            # Same per-tenant serialization the API's link endpoint and the
            # stop-event path take, so a sweep can never race a relink into
            # two live workers for one WhatsApp account.
            conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (tenant_id,))

            row = conn.execute(
                "SELECT worker_task_id, status, "
                "EXTRACT(EPOCH FROM (now() - last_seen_at)), "
                "EXTRACT(EPOCH FROM (now() - link_launched_at)), "
                "auth_state_enc IS NOT NULL "
                "FROM wa_sessions WHERE tenant_id = %s",
                (tenant_id,),
            ).fetchone()
            if row is None:
                continue

            worker_task_id, status, seconds_since_seen, seconds_since_launch, has_credentials = row
            if status not in RELAUNCHABLE_STATUSES:
                continue
            # Stored credentials are what separates a session that WANTS a
            # worker from one that merely looks like it. An abandoned
            # pairing attempt sits at 'connecting' forever with no creds:
            # nobody ever completed the link, so relaunching it would start
            # a WhatsApp connection nobody asked for, again every sweep.
            # Found the hard way - without this the first sweep resurrected
            # a worker for every dead test tenant in the stack at once.
            if not has_credentials:
                continue
            if not is_stale(seconds_since_seen, seconds_since_launch):
                continue
            if len(results) >= MAX_RELAUNCHES_PER_SWEEP:
                logger.error(
                    "worker_supervisor sweep capped at %d relaunches; skipping tenant=%s and any others. "
                    "More than a few stale sessions at once means the selection is wrong, not that the fleet died.",
                    MAX_RELAUNCHES_PER_SWEEP,
                    tenant_id,
                )
                break

            # Stop the wedged task explicitly. The ownership fence cannot
            # retire this one on its own: fencing only bites when a worker
            # WRITES, and a hung worker writes nothing, so without this it
            # would linger and fight the replacement.
            try:
                stop_task(tenant_id, worker_task_id)
            except Exception:  # noqa: BLE001 - never block the relaunch
                logger.warning("failed to stop wedged worker tenant=%s arn=%s", tenant_id, worker_task_id, exc_info=True)

            new_task_arn = relaunch(tenant_id)
            conn.execute(
                "UPDATE wa_sessions "
                "SET worker_task_id = %s, link_launched_at = now(), last_seen_at = now(), status = 'connecting' "
                "WHERE tenant_id = %s",
                (new_task_arn, tenant_id),
            )

        logger.info(
            "worker_supervisor relaunched stale tenant=%s wedged=%s new=%s status=%s idle_s=%s",
            tenant_id,
            worker_task_id,
            new_task_arn,
            status,
            round(seconds_since_seen) if seconds_since_seen is not None else None,
        )
        results.append(
            {
                "action": "relaunched",
                "reason": "stale_heartbeat",
                "tenant_id": tenant_id,
                "task_arn": new_task_arn,
            }
        )

    return results


def process_stop_event(
    conn: psycopg.Connection, event: dict, relaunch: Relauncher
) -> dict:
    """Decide and act on one ECS Task State Change (STOPPED) event.

    Returns a small summary dict (action + reason + ids) for structured
    logging and tests. Never raises for an ordinary skip; a genuinely
    malformed event that yields no tenant id is ignored, not fatal.
    """
    detail = event.get("detail") or {}
    stop_code = detail.get("stopCode")
    stopped_task_arn = detail.get("taskArn")
    tenant_id = extract_tenant_id(detail)

    if tenant_id is None:
        logger.info(
            "worker_supervisor ignore: no TENANT_ID on stopped task arn=%s stop_code=%s",
            stopped_task_arn,
            stop_code,
        )
        return {"action": "ignored", "reason": "no_tenant_id", "task_arn": stopped_task_arn}

    # Short-circuit a deliberate stop before touching the DB - this is the
    # common case (every re-link stops the old worker) and needs no read.
    if not should_relaunch(stop_code):
        logger.info(
            "worker_supervisor skip: deliberate stop tenant=%s stop_code=%s arn=%s",
            tenant_id,
            stop_code,
            stopped_task_arn,
        )
        return {"action": "skipped", "reason": SKIP_DELIBERATE, "tenant_id": tenant_id}

    with tenant_scope(conn, tenant_id):
        # Serialize concurrent decisions for this tenant, the same guard the
        # API's link endpoint uses against duplicate workers racing one
        # WhatsApp account. Released on commit.
        conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (tenant_id,))

        row = conn.execute(
            "SELECT worker_task_id, status, EXTRACT(EPOCH FROM (now() - link_launched_at)) "
            "FROM wa_sessions WHERE tenant_id = %s",
            (tenant_id,),
        ).fetchone()
        session = (
            SessionState(worker_task_id=row[0], status=row[1], seconds_since_launch=row[2])
            if row is not None
            else None
        )

        decision = evaluate_relaunch(stop_code, stopped_task_arn, session)
        if decision != RELAUNCH:
            logger.info(
                "worker_supervisor skip: %s tenant=%s arn=%s recorded=%s status=%s",
                decision,
                tenant_id,
                stopped_task_arn,
                session.worker_task_id if session else None,
                session.status if session else None,
            )
            return {"action": "skipped", "reason": decision, "tenant_id": tenant_id}

        # A registered session resumes from its saved creds, so NO
        # PAIRING_PHONE_NUMBER: relaunching one would restart QR/pairing on
        # an already-linked account. The launcher only sets TENANT_ID.
        new_task_arn = relaunch(tenant_id)
        conn.execute(
            "UPDATE wa_sessions "
            "SET worker_task_id = %s, link_launched_at = now(), status = 'connecting' "
            "WHERE tenant_id = %s",
            (new_task_arn, tenant_id),
        )

    logger.info(
        "worker_supervisor relaunched tenant=%s dead=%s new=%s stop_code=%s",
        tenant_id,
        stopped_task_arn,
        new_task_arn,
        stop_code,
    )
    return {
        "action": "relaunched",
        "reason": RELAUNCH,
        "tenant_id": tenant_id,
        "task_arn": new_task_arn,
    }
