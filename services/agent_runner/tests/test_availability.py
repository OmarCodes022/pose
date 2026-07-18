from datetime import date, datetime, time

from agent_runner.availability import ExistingBooking, Interval, compute_slots

MONDAY = date(2026, 7, 20)  # a Monday
EARLY = datetime(2026, 7, 1)  # well before any target date, so "now" never filters slots out


def test_generates_slots_within_open_interval():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={},
        existing_bookings=[],
        duration_min=45,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    # 45-minute slots every 15 minutes within a 60-minute window: 10:00 and 10:15 fit, 10:30 does not (ends 11:15)
    assert slots == [datetime(2026, 7, 20, 10, 0), datetime(2026, 7, 20, 10, 15)]


def test_buffer_extends_slot_length():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={},
        existing_bookings=[],
        duration_min=45,
        buffer_min=15,
        overbook_ratio=2,
        now=EARLY,
    )
    # 60-minute slots (45 + 15 buffer) in a 60-minute window: only 10:00 fits
    assert slots == [datetime(2026, 7, 20, 10, 0)]


def test_no_rules_for_weekday_means_no_slots():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={1: [Interval(time(10, 0), time(11, 0))]},  # Tuesday only
        exceptions={},
        existing_bookings=[],
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert slots == []


def test_closed_exception_overrides_weekly_rule():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={MONDAY: None},
        existing_bookings=[],
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert slots == []


def test_modified_exception_replaces_intervals():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={MONDAY: [Interval(time(14, 0), time(14, 30))]},
        existing_bookings=[],
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert slots == [datetime(2026, 7, 20, 14, 0)]


def test_confirmed_booking_blocks_overlapping_slots():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={},
        existing_bookings=[
            ExistingBooking(datetime(2026, 7, 20, 10, 0), datetime(2026, 7, 20, 10, 30), "confirmed")
        ],
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert datetime(2026, 7, 20, 10, 0) not in slots


def test_tentative_bookings_allowed_up_to_overbook_ratio():
    existing = [
        ExistingBooking(datetime(2026, 7, 20, 10, 0), datetime(2026, 7, 20, 10, 30), "tentative"),
    ]
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(10, 30))]},
        exceptions={},
        existing_bookings=existing,
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert datetime(2026, 7, 20, 10, 0) in slots


def test_tentative_bookings_blocked_once_overbook_ratio_reached():
    existing = [
        ExistingBooking(datetime(2026, 7, 20, 10, 0), datetime(2026, 7, 20, 10, 30), "tentative"),
        ExistingBooking(datetime(2026, 7, 20, 10, 0), datetime(2026, 7, 20, 10, 30), "tentative"),
    ]
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(10, 30))]},
        exceptions={},
        existing_bookings=existing,
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=EARLY,
    )
    assert datetime(2026, 7, 20, 10, 0) not in slots


def test_past_slots_are_excluded():
    slots = compute_slots(
        target_date=MONDAY,
        weekly_rules={0: [Interval(time(10, 0), time(11, 0))]},
        exceptions={},
        existing_bookings=[],
        duration_min=30,
        buffer_min=0,
        overbook_ratio=2,
        now=datetime(2026, 7, 20, 10, 20),
    )
    assert datetime(2026, 7, 20, 10, 0) not in slots
    assert datetime(2026, 7, 20, 10, 30) in slots
