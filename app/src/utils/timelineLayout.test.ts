import { dayAvailabilityHours, layoutDayTimeline, localDateKeyOf, timelineHourRange } from './timelineLayout';
import type { BookingSummary } from '../api/bookings';

function booking(overrides: Partial<BookingSummary> & Pick<BookingSummary, 'booking_id' | 'starts_at' | 'ends_at'>): BookingSummary {
  return {
    customer_id: 'cust1',
    customer_name: 'Jamal',
    service_id: 's1',
    service_name: 'Haircut',
    state: 'confirmed',
    ...overrides,
  };
}

describe('layoutDayTimeline', () => {
  it('gives a single non-overlapping booking column 0 of 1', () => {
    const blocks = layoutDayTimeline([booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' })]);

    expect(blocks).toEqual([
      { booking: expect.objectContaining({ booking_id: 'b1' }), startMinutes: 9 * 60, durationMinutes: 30, column: 0, columnCount: 1 },
    ]);
  });

  it('stacks two overlapping bookings into separate columns of the same cluster', () => {
    const b1 = booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' });
    const b2 = booking({ booking_id: 'b2', starts_at: '2026-03-05T09:15:00', ends_at: '2026-03-05T09:45:00' });

    const blocks = layoutDayTimeline([b2, b1]);

    const byId = Object.fromEntries(blocks.map((b) => [b.booking.booking_id, b]));
    expect(byId.b1.column).toBe(0);
    expect(byId.b2.column).toBe(1);
    expect(byId.b1.columnCount).toBe(2);
    expect(byId.b2.columnCount).toBe(2);
  });

  it('does not treat back-to-back bookings as overlapping', () => {
    const b1 = booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' });
    const b2 = booking({ booking_id: 'b2', starts_at: '2026-03-05T09:30:00', ends_at: '2026-03-05T10:00:00' });

    const blocks = layoutDayTimeline([b1, b2]);

    expect(blocks.every((b) => b.column === 0 && b.columnCount === 1)).toBe(true);
  });

  it('reuses a column once its previous occupant has ended', () => {
    const b1 = booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' });
    const b2 = booking({ booking_id: 'b2', starts_at: '2026-03-05T09:10:00', ends_at: '2026-03-05T09:40:00' });
    const b3 = booking({ booking_id: 'b3', starts_at: '2026-03-05T09:35:00', ends_at: '2026-03-05T10:00:00' });

    const blocks = layoutDayTimeline([b1, b2, b3]);
    const byId = Object.fromEntries(blocks.map((b) => [b.booking.booking_id, b]));

    // b1 and b3 don't overlap each other, only b2 overlaps both, so b3
    // can safely reuse b1's column - still a 2-column cluster overall.
    expect(byId.b1.column).toBe(0);
    expect(byId.b2.column).toBe(1);
    expect(byId.b3.column).toBe(0);
    expect(byId.b1.columnCount).toBe(2);
    expect(byId.b3.columnCount).toBe(2);
  });

  it('keeps two unrelated clusters independent', () => {
    const morning = booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' });
    const afternoon1 = booking({ booking_id: 'b2', starts_at: '2026-03-05T14:00:00', ends_at: '2026-03-05T14:30:00' });
    const afternoon2 = booking({ booking_id: 'b3', starts_at: '2026-03-05T14:15:00', ends_at: '2026-03-05T14:45:00' });

    const blocks = layoutDayTimeline([morning, afternoon1, afternoon2]);
    const byId = Object.fromEntries(blocks.map((b) => [b.booking.booking_id, b]));

    expect(byId.b1.columnCount).toBe(1);
    expect(byId.b2.columnCount).toBe(2);
    expect(byId.b3.columnCount).toBe(2);
  });
});

describe('timelineHourRange', () => {
  it('defaults to a 7-21 business day when there are no bookings', () => {
    expect(timelineHourRange([])).toEqual({ startHour: 7, endHour: 21 });
  });

  it('widens to fit a booking that starts early or ends late', () => {
    const early = booking({ booking_id: 'b1', starts_at: '2026-03-05T06:30:00', ends_at: '2026-03-05T07:00:00' });
    const late = booking({ booking_id: 'b2', starts_at: '2026-03-05T21:30:00', ends_at: '2026-03-05T22:15:00' });

    expect(timelineHourRange([early, late])).toEqual({ startHour: 6, endHour: 23 });
  });

  it('spans the availability window (open .. close + 3h) when provided', () => {
    // Open 09:00, close 17:00 -> 9 .. 17+3 = 20, no bookings to widen it.
    expect(timelineHourRange([], { openHour: 9, closeHour: 17 })).toEqual({ startHour: 9, endHour: 20 });
  });

  it('unions the availability window with out-of-hours bookings', () => {
    const early = booking({ booking_id: 'b1', starts_at: '2026-03-05T07:30:00', ends_at: '2026-03-05T08:00:00' });
    const late = booking({ booking_id: 'b2', starts_at: '2026-03-05T20:30:00', ends_at: '2026-03-05T21:45:00' });

    // Availability 09 .. 17+3=20, but a 07:30 booking pulls the start to 7
    // and a booking ending 21:45 pushes the end to 22 - nothing clipped.
    expect(timelineHourRange([early, late], { openHour: 9, closeHour: 17 })).toEqual({ startHour: 7, endHour: 22 });
  });

  it('does not push the end past midnight when close + 3h would overflow', () => {
    // Close 23:00 -> +3 = 26, capped at 24 (midnight / end of grid).
    expect(timelineHourRange([], { openHour: 8, closeHour: 23 })).toEqual({ startHour: 8, endHour: 24 });
  });

  it('falls back to the 7-21 business day when the day is closed (no availability)', () => {
    expect(timelineHourRange([], null)).toEqual({ startHour: 7, endHour: 21 });
    const late = booking({ booking_id: 'b1', starts_at: '2026-03-05T21:30:00', ends_at: '2026-03-05T22:15:00' });
    expect(timelineHourRange([late], null)).toEqual({ startHour: 7, endHour: 23 });
  });
});

describe('dayAvailabilityHours', () => {
  it('returns null for a closed day with no rules', () => {
    expect(dayAvailabilityHours([])).toBeNull();
  });

  it('derives earliest open and latest close across multiple rules', () => {
    const hours = dayAvailabilityHours([
      { start_time: '09:00:00', end_time: '12:00:00' },
      { start_time: '14:00:00', end_time: '18:30:00' },
    ]);
    // Earliest open 09:00 -> 9, latest close 18:30 -> ceil 19.
    expect(hours).toEqual({ openHour: 9, closeHour: 19 });
  });

  it('clamps a past-midnight close to end-of-day (hour 24)', () => {
    // Open 18:00, close 01:00 wraps past midnight -> treated as 24.
    expect(dayAvailabilityHours([{ start_time: '18:00:00', end_time: '01:00:00' }])).toEqual({
      openHour: 18,
      closeHour: 24,
    });
  });

  it('treats a 00:00 close as end-of-day (hour 24)', () => {
    expect(dayAvailabilityHours([{ start_time: '08:00:00', end_time: '00:00:00' }])).toEqual({
      openHour: 8,
      closeHour: 24,
    });
  });
});

describe('localDateKeyOf', () => {
  it('returns the local calendar date of a datetime with no timezone suffix', () => {
    expect(localDateKeyOf('2026-03-05T09:00:00')).toBe('2026-03-05');
  });
});
