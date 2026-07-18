"""Slot computation for check_availability (SPEC.md section 3.2/3.3).

Pure code, no I/O: weekly template minus exceptions minus existing
bookings, respecting duration + buffer and the overbook_ratio cap on
tentatives. Operates entirely in naive local datetimes - the caller
(tools.py) is responsible for converting to/from the tenant timezone
and UTC at the boundary, so this module never has to think about
timezone conversion, only slot arithmetic.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

SLOT_STEP_MIN = 15


@dataclass(frozen=True)
class Interval:
    start: time
    end: time


@dataclass(frozen=True)
class ExistingBooking:
    starts_at: datetime
    ends_at: datetime
    state: str  # 'tentative' | 'confirmed' | any other state is ignored


def compute_slots(
    *,
    target_date: date,
    weekly_rules: dict[int, list[Interval]],
    exceptions: dict[date, list[Interval] | None],
    existing_bookings: list[ExistingBooking],
    duration_min: int,
    buffer_min: int,
    overbook_ratio: int,
    now: datetime,
) -> list[datetime]:
    if target_date in exceptions:
        override = exceptions[target_date]
        if override is None:
            return []  # 'closed' exception for this date
        intervals = override
    else:
        intervals = weekly_rules.get(target_date.weekday(), [])

    slot_length = timedelta(minutes=duration_min + buffer_min)
    step = timedelta(minutes=SLOT_STEP_MIN)
    day_bookings = [
        b for b in existing_bookings if b.starts_at.date() <= target_date <= b.ends_at.date()
    ]

    slots: list[datetime] = []
    for interval in intervals:
        cursor = datetime.combine(target_date, interval.start)
        interval_end = datetime.combine(target_date, interval.end)
        while cursor + slot_length <= interval_end:
            if cursor >= now and _slot_is_free(cursor, cursor + slot_length, day_bookings, overbook_ratio):
                slots.append(cursor)
            cursor += step
    return slots


def _slot_is_free(start: datetime, end: datetime, bookings: list[ExistingBooking], overbook_ratio: int) -> bool:
    overlapping = [b for b in bookings if b.starts_at < end and start < b.ends_at]
    if any(b.state == "confirmed" for b in overlapping):
        return False
    tentative_count = sum(1 for b in overlapping if b.state == "tentative")
    return tentative_count < overbook_ratio
