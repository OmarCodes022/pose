"""Agent tools (SPEC.md section 7.3): get_services, check_availability,
set_captured_data, complete_flow_step, create_tentative_booking
(Phase 1), plus save_customer_detail (section 10.3's CRM
auto-enrichment - the agent picks up a name or preference naturally in
conversation and it persists to the customer sheet).

Every tool takes a ToolContext plus the arguments the model supplied
and talks to Postgres directly - `executor.py` is what wraps each
call in shared.tenant_scope, so RLS is the actual enforcement
boundary even if a tool here has a bug. create_tentative_booking is
the one gated write: it hard-refuses in code rather than trusting the
model's judgment about whether the flow is complete (section 4.2).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

import psycopg
from psycopg.types.json import Jsonb

from .availability import ExistingBooking, Interval, compute_slots


@dataclass
class ToolContext:
    conn: psycopg.Connection
    tenant_id: str
    conversation_id: str
    customer_id: str
    active_language: str


class ToolError(Exception):
    """A tool refused to act. The message is safe to relay to the model
    as the tool result content - never an internal stack trace."""


def get_services(ctx: ToolContext) -> dict[str, Any]:
    rows = ctx.conn.execute(
        "SELECT id, labels, duration_min, buffer_min, price_min, price_max, ai_notes "
        "FROM services WHERE tenant_id = %s AND active = true ORDER BY sort_order NULLS LAST, id",
        (ctx.tenant_id,),
    ).fetchall()
    services = []
    for service_id, labels, duration_min, buffer_min, price_min, price_max, ai_notes in rows:
        label = (labels or {}).get(ctx.active_language) or next(iter((labels or {}).values()), {})
        services.append(
            {
                "service_id": str(service_id),
                "name": label.get("name"),
                "description": label.get("desc"),
                "duration_min": duration_min,
                "buffer_min": buffer_min,
                "price_min": float(price_min) if price_min is not None else None,
                "price_max": float(price_max) if price_max is not None else None,
                "ai_notes": ai_notes,
            }
        )
    return {"services": services}


def check_availability(ctx: ToolContext, *, service_id: str, date_from: str, date_to: str) -> dict[str, Any]:
    service_row = ctx.conn.execute(
        "SELECT duration_min, buffer_min, active FROM services WHERE tenant_id = %s AND id = %s",
        (ctx.tenant_id, service_id),
    ).fetchone()
    if service_row is None or not service_row[2]:
        return {"slots": [], "error": "unknown_or_inactive_service"}
    duration_min, buffer_min, _active = service_row

    tenant_row = ctx.conn.execute(
        "SELECT timezone, overbook_ratio FROM tenants WHERE id = %s", (ctx.tenant_id,)
    ).fetchone()
    tz = ZoneInfo(tenant_row[0])
    overbook_ratio = tenant_row[1]

    weekly_rules = _fetch_weekly_rules(ctx.conn, ctx.tenant_id, service_id)
    start_date = date.fromisoformat(date_from)
    end_date = date.fromisoformat(date_to)
    exceptions = _fetch_exceptions(ctx.conn, ctx.tenant_id, start_date, end_date)

    range_start_utc = datetime.combine(start_date, datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)
    range_end_utc = datetime.combine(
        end_date + timedelta(days=1), datetime.min.time(), tzinfo=tz
    ).astimezone(timezone.utc)

    booking_rows = ctx.conn.execute(
        "SELECT starts_at, ends_at, state FROM bookings "
        "WHERE tenant_id = %s AND state IN ('tentative', 'confirmed') "
        "AND starts_at < %s AND ends_at > %s",
        (ctx.tenant_id, range_end_utc, range_start_utc),
    ).fetchall()
    local_bookings = [
        ExistingBooking(
            starts_at=starts_at.astimezone(tz).replace(tzinfo=None),
            ends_at=ends_at.astimezone(tz).replace(tzinfo=None),
            state=state,
        )
        for starts_at, ends_at, state in booking_rows
    ]

    now_local = datetime.now(timezone.utc).astimezone(tz).replace(tzinfo=None)

    all_slots: list[str] = []
    day = start_date
    while day <= end_date:
        local_slots = compute_slots(
            target_date=day,
            weekly_rules=weekly_rules,
            exceptions=exceptions,
            existing_bookings=local_bookings,
            duration_min=duration_min,
            buffer_min=buffer_min,
            overbook_ratio=overbook_ratio,
            now=now_local,
        )
        all_slots.extend(dt.replace(tzinfo=tz).astimezone(timezone.utc).isoformat() for dt in local_slots)
        day += timedelta(days=1)

    return {"slots": all_slots}


def _enabled_flow_rows(conn: psycopg.Connection, tenant_id: str) -> list[tuple[Any, ...]]:
    """(key, required, data_captured) for every enabled step, flow order."""
    return conn.execute(
        'SELECT key, required, data_captured FROM flow_steps '
        'WHERE tenant_id = %s AND enabled = true ORDER BY "order"',
        (tenant_id,),
    ).fetchall()


def first_incomplete_step(flow_keys_in_order: list[str], completed_steps: list[str]) -> str | None:
    """The step the conversation is ON: the first enabled step not yet
    completed, or None once every step is done. This is the single
    definition of "current step" - never the last step touched."""
    return next((key for key in flow_keys_in_order if key not in completed_steps), None)


def _load_flow_progress(ctx: ToolContext) -> tuple[dict[str, Any], list[str]]:
    conv_row = ctx.conn.execute(
        "SELECT captured_data, completed_steps FROM conversations WHERE tenant_id = %s AND id = %s",
        (ctx.tenant_id, ctx.conversation_id),
    ).fetchone()
    return dict(conv_row[0] or {}), list(conv_row[1] or [])


def _store_flow_progress(
    ctx: ToolContext, captured_data: dict[str, Any], completed_steps: list[str], current_step: str | None
) -> None:
    ctx.conn.execute(
        "UPDATE conversations SET captured_data = %s, completed_steps = %s, current_step = %s "
        "WHERE tenant_id = %s AND id = %s",
        (Jsonb(captured_data), Jsonb(completed_steps), current_step, ctx.tenant_id, ctx.conversation_id),
    )


def set_captured_data(ctx: ToolContext, *, step_key: str, field: str, value: Any) -> dict[str, Any]:
    flow_rows = _enabled_flow_rows(ctx.conn, ctx.tenant_id)
    declared_by_key = {key: (declared or []) for key, _required, declared in flow_rows}
    if step_key not in declared_by_key:
        raise ToolError(f"unknown or disabled flow step: {step_key}")
    declared_fields = declared_by_key[step_key]
    if field not in declared_fields:
        raise ToolError(f"field '{field}' is not declared for step '{step_key}'")

    captured_data, completed_steps = _load_flow_progress(ctx)

    captured_data[field] = value
    step_complete = all(f in captured_data for f in declared_fields)
    if step_complete and step_key not in completed_steps:
        completed_steps.append(step_key)

    # current_step is always derived, never "the step just touched": early
    # capture of later-step data must not jump the conversation forward.
    current_step = first_incomplete_step([key for key, _r, _d in flow_rows], completed_steps)
    _store_flow_progress(ctx, captured_data, completed_steps, current_step)
    return {
        "captured_data": captured_data,
        "completed_steps": completed_steps,
        "step_complete": step_complete,
        "current_step": current_step,
    }


def complete_flow_step(ctx: ToolContext, *, step_key: str) -> dict[str, Any]:
    """Mark a flow step done and advance to the next one.

    This is the only way a step WITHOUT declared data fields (greeting,
    propose_services...) can ever complete - set_captured_data refuses
    them by design, which previously froze every conversation at
    "not started" and deadlocked create_tentative_booking forever.
    Order is code-enforced: a required earlier step can never be
    skipped, and a step with declared data cannot complete until that
    data is captured. Optional steps may be skipped past.
    """
    flow_rows = _enabled_flow_rows(ctx.conn, ctx.tenant_id)
    flow_keys = [key for key, _required, _declared in flow_rows]
    if step_key not in flow_keys:
        raise ToolError(f"unknown or disabled flow step: {step_key}")

    captured_data, completed_steps = _load_flow_progress(ctx)
    if step_key in completed_steps:
        return {
            "completed_steps": completed_steps,
            "current_step": first_incomplete_step(flow_keys, completed_steps),
            "already_complete": True,
        }

    step_index = flow_keys.index(step_key)
    missing_prior = [
        key
        for key, required, _declared in flow_rows[:step_index]
        if required and key not in completed_steps
    ]
    if missing_prior:
        raise ToolError(
            f"cannot complete '{step_key}' yet, earlier required steps are not done: "
            f"{', '.join(missing_prior)}. Work through them in order first."
        )

    declared_fields = next(declared for key, _r, declared in flow_rows if key == step_key) or []
    missing_fields = [f for f in declared_fields if f not in captured_data]
    if missing_fields:
        raise ToolError(
            f"cannot complete '{step_key}' before capturing: {', '.join(missing_fields)} "
            "(record each with set_captured_data first)"
        )

    completed_steps.append(step_key)
    current_step = first_incomplete_step(flow_keys, completed_steps)
    _store_flow_progress(ctx, captured_data, completed_steps, current_step)
    return {"completed_steps": completed_steps, "current_step": current_step, "step_complete": True}


def create_tentative_booking(ctx: ToolContext, *, service_id: str, starts_at: str) -> dict[str, Any]:
    # confirmation_notice is excluded here on purpose: it is the final
    # step, delivered from *inside* this booking's own success payload,
    # so requiring it beforehand would deadlock every booking.
    flow_rows = ctx.conn.execute(
        "SELECT key FROM flow_steps WHERE tenant_id = %s AND enabled = true AND required = true "
        "AND key != 'confirmation_notice'",
        (ctx.tenant_id,),
    ).fetchall()
    conv_row = ctx.conn.execute(
        "SELECT completed_steps FROM conversations WHERE tenant_id = %s AND id = %s",
        (ctx.tenant_id, ctx.conversation_id),
    ).fetchone()
    completed_steps = set(conv_row[0] or [])

    missing_steps = [key for (key,) in flow_rows if key not in completed_steps]
    if missing_steps:
        raise ToolError(f"cannot book yet, required steps not complete: {', '.join(missing_steps)}")

    service_row = ctx.conn.execute(
        "SELECT duration_min, buffer_min, active FROM services WHERE tenant_id = %s AND id = %s",
        (ctx.tenant_id, service_id),
    ).fetchone()
    if service_row is None or not service_row[2]:
        raise ToolError("unknown or inactive service")
    duration_min, buffer_min, _active = service_row

    starts_dt = datetime.fromisoformat(starts_at)
    if starts_dt.tzinfo is None:
        raise ToolError("starts_at must be timezone-aware")
    starts_dt = starts_dt.astimezone(timezone.utc)
    ends_dt = starts_dt + timedelta(minutes=duration_min + buffer_min)

    if starts_dt <= datetime.now(timezone.utc):
        raise ToolError("cannot book in the past")

    overbook_ratio = ctx.conn.execute(
        "SELECT overbook_ratio FROM tenants WHERE id = %s", (ctx.tenant_id,)
    ).fetchone()[0]

    overlap_rows = ctx.conn.execute(
        "SELECT state FROM bookings WHERE tenant_id = %s AND state IN ('tentative','confirmed') "
        "AND starts_at < %s AND ends_at > %s",
        (ctx.tenant_id, ends_dt, starts_dt),
    ).fetchall()
    if any(state == "confirmed" for (state,) in overlap_rows):
        raise ToolError("slot is no longer available")
    tentative_count = sum(1 for (state,) in overlap_rows if state == "tentative")
    if tentative_count >= overbook_ratio:
        raise ToolError("slot is fully booked (overbook limit reached)")

    booking_id = ctx.conn.execute(
        "INSERT INTO bookings (tenant_id, customer_id, service_id, conversation_id, starts_at, ends_at, "
        "state, state_history, created_by) VALUES (%s, %s, %s, %s, %s, %s, 'tentative', %s, 'agent') "
        "RETURNING id",
        (
            ctx.tenant_id,
            ctx.customer_id,
            service_id,
            ctx.conversation_id,
            starts_dt,
            ends_dt,
            Jsonb([{"state": "tentative", "at": datetime.now(timezone.utc).isoformat(), "actor": "agent"}]),
        ),
    ).fetchone()[0]

    return {
        "booking_id": str(booking_id),
        "starts_at": starts_dt.isoformat(),
        "ends_at": ends_dt.isoformat(),
        "state": "tentative",
        "must_tell_customer": (
            "Tell the customer this booking is tentative and they must reconfirm shortly before "
            "the appointment, or it will be released. Then mark the confirmation_notice step done "
            "with complete_flow_step."
        ),
    }


_CUSTOMER_DETAIL_FIELDS = {"display_name", "notes"}


def save_customer_detail(ctx: ToolContext, *, field: str, value: str) -> dict[str, Any]:
    if field not in _CUSTOMER_DETAIL_FIELDS:
        raise ToolError(f"field '{field}' cannot be set via save_customer_detail")

    if field == "notes":
        # Notes accumulate across conversations rather than overwrite -
        # a preference picked up today should not erase one from last
        # month.
        row = ctx.conn.execute(
            "SELECT notes FROM customers WHERE tenant_id = %s AND id = %s",
            (ctx.tenant_id, ctx.customer_id),
        ).fetchone()
        existing = (row[0] or "").strip() if row else ""
        new_value = f"{existing}\n{value}".strip() if existing else value
    else:
        new_value = value

    ctx.conn.execute(
        f"UPDATE customers SET {field} = %s WHERE tenant_id = %s AND id = %s",
        (new_value, ctx.tenant_id, ctx.customer_id),
    )
    return {"field": field, "value": new_value}


def _fetch_weekly_rules(conn: psycopg.Connection, tenant_id: str, service_id: str) -> dict[int, list[Interval]]:
    rows = conn.execute(
        "SELECT weekday, start_time, end_time FROM availability_rules "
        "WHERE tenant_id = %s AND service_id = %s ORDER BY weekday, start_time",
        (tenant_id, service_id),
    ).fetchall()
    if not rows:
        rows = conn.execute(
            "SELECT weekday, start_time, end_time FROM availability_rules "
            "WHERE tenant_id = %s AND service_id IS NULL ORDER BY weekday, start_time",
            (tenant_id,),
        ).fetchall()
    rules: dict[int, list[Interval]] = {}
    for weekday, start_time, end_time in rows:
        rules.setdefault(weekday, []).append(Interval(start_time, end_time))
    return rules


def _fetch_exceptions(
    conn: psycopg.Connection, tenant_id: str, start_date: date, end_date: date
) -> dict[date, list[Interval] | None]:
    rows = conn.execute(
        "SELECT date_from, date_to, kind, intervals FROM availability_exceptions "
        "WHERE tenant_id = %s AND date_to >= %s AND date_from <= %s",
        (tenant_id, start_date, end_date),
    ).fetchall()
    exceptions: dict[date, list[Interval] | None] = {}
    for ex_from, ex_to, kind, intervals in rows:
        day = max(ex_from, start_date)
        last = min(ex_to, end_date)
        while day <= last:
            if kind == "closed":
                exceptions[day] = None
            else:
                exceptions[day] = [
                    Interval(_parse_time(iv["start"]), _parse_time(iv["end"])) for iv in (intervals or [])
                ]
            day += timedelta(days=1)
    return exceptions


def _parse_time(value: str):
    from datetime import time as time_cls

    hour, minute = value.split(":")
    return time_cls(int(hour), int(minute))
