import { calendarStateOf, historyBucketOf, historyStats, isPastSlot } from './bookingDisplay';

const NOW = new Date('2026-07-22T14:35:00Z');
const FUTURE = '2026-07-22T16:00:00Z';
const PAST = '2026-07-22T13:00:00Z';

describe('isPastSlot', () => {
  it('is true only once the slot window has fully ended', () => {
    expect(isPastSlot(PAST, NOW)).toBe(true);
    expect(isPastSlot(FUTURE, NOW)).toBe(false);
  });

  it('never degrades on an unparseable timestamp', () => {
    expect(isPastSlot('not-a-date', NOW)).toBe(false);
  });
});

describe('calendarStateOf', () => {
  it('maps raw backend states onto the four design states', () => {
    expect(calendarStateOf('confirmed', FUTURE, NOW)).toBe('confirmed');
    expect(calendarStateOf('completed', PAST, NOW)).toBe('confirmed');
    expect(calendarStateOf('confirmation_pending_approval', FUTURE, NOW)).toBe('awaiting');
    expect(calendarStateOf('tentative', FUTURE, NOW)).toBe('tentative');
    expect(calendarStateOf('awaiting_customer_confirmation', FUTURE, NOW)).toBe('tentative');
    expect(calendarStateOf('rescheduled_pending', FUTURE, NOW)).toBe('tentative');
    expect(calendarStateOf('cancelled', FUTURE, NOW)).toBe('cancelled');
    expect(calendarStateOf('cancelled_manual', FUTURE, NOW)).toBe('cancelled');
    expect(calendarStateOf('expired', PAST, NOW)).toBe('cancelled');
    expect(calendarStateOf('no_show', PAST, NOW)).toBe('cancelled');
  });

  it('never lets a past slot stay tentative or awaiting (hard rule)', () => {
    expect(calendarStateOf('tentative', PAST, NOW)).toBe('cancelled');
    expect(calendarStateOf('awaiting_customer_confirmation', PAST, NOW)).toBe('cancelled');
    expect(calendarStateOf('confirmation_pending_approval', PAST, NOW)).toBe('cancelled');
  });

  it('leaves past confirmed slots confirmed', () => {
    expect(calendarStateOf('confirmed', PAST, NOW)).toBe('confirmed');
  });
});

describe('historyBucketOf', () => {
  it('maps outcomes onto the history buckets', () => {
    expect(historyBucketOf('completed', PAST, NOW)).toBe('done');
    expect(historyBucketOf('no_show', PAST, NOW)).toBe('noshow');
    expect(historyBucketOf('cancelled', PAST, NOW)).toBe('cancelled');
    expect(historyBucketOf('cancelled_manual', FUTURE, NOW)).toBe('cancelled');
    expect(historyBucketOf('expired', PAST, NOW)).toBe('cancelled');
  });

  it('shows future holds and confirmations as upcoming', () => {
    expect(historyBucketOf('confirmed', FUTURE, NOW)).toBe('upcoming');
    expect(historyBucketOf('tentative', FUTURE, NOW)).toBe('upcoming');
    expect(historyBucketOf('confirmation_pending_approval', FUTURE, NOW)).toBe('upcoming');
  });

  it('degrades ended slots: confirmed becomes done, unconfirmed holds become cancelled', () => {
    expect(historyBucketOf('confirmed', PAST, NOW)).toBe('done');
    expect(historyBucketOf('tentative', PAST, NOW)).toBe('cancelled');
    expect(historyBucketOf('confirmation_pending_approval', PAST, NOW)).toBe('cancelled');
  });
});

describe('historyStats', () => {
  it('counts the same buckets the history list renders, excluding upcoming from total', () => {
    const stats = historyStats(
      [
        { state: 'completed', ends_at: PAST },
        { state: 'completed', ends_at: PAST },
        { state: 'confirmed', ends_at: PAST }, // sweeper lag: still done
        { state: 'no_show', ends_at: PAST },
        { state: 'cancelled', ends_at: PAST },
        { state: 'expired', ends_at: PAST },
        { state: 'confirmed', ends_at: FUTURE }, // upcoming: not an outcome yet
        { state: 'tentative', ends_at: FUTURE },
      ],
      NOW,
    );

    expect(stats).toEqual({ total: 6, done: 3, no: 1, cancel: 2 });
  });

  it('is all zeros for a customer with no bookings', () => {
    expect(historyStats([], NOW)).toEqual({ total: 0, done: 0, no: 0, cancel: 0 });
  });
});
