// The posé design draws bookings in exactly four visual states
// (prototype dayLayout `S` map / weekLayout `C` map / customer-history
// `stC`+`stL` maps), while the backend keeps ten raw states
// (db/migrations/0001_init.sql). This module is the single raw-state ->
// design-bucket mapping every surface derives from - day timeline, week
// chips, booking sheet, customer history and the stat tiles - so one
// booking always reads the same everywhere.
export type CalendarDisplayState = 'confirmed' | 'tentative' | 'awaiting' | 'cancelled';

// Raw -> design bucket, before any time-based degradation:
//   confirmed (sage)  - confirmed, completed (a confirmed slot that happened)
//   awaiting (amber)  - confirmation_pending_approval: the AI needs the
//                       provider's approval before it confirms
//   tentative (amber) - tentative / awaiting_customer_confirmation /
//                       rescheduled_pending: the AI is holding the slot
//                       while it waits on the client
//   cancelled (muted) - cancelled / cancelled_manual / expired / no_show
//                       and anything unknown
function baseCalendarState(state: string): CalendarDisplayState {
  switch (state) {
    case 'confirmed':
    case 'completed':
      return 'confirmed';
    case 'confirmation_pending_approval':
      return 'awaiting';
    case 'tentative':
    case 'awaiting_customer_confirmation':
    case 'rescheduled_pending':
      return 'tentative';
    default:
      return 'cancelled';
  }
}

// A slot is past once its window has fully ended. An unparseable
// timestamp is treated as not past (never degrade on bad data).
export function isPastSlot(endsAt: string, now: Date = new Date()): boolean {
  const end = new Date(endsAt).getTime();
  return !Number.isNaN(end) && end <= now.getTime();
}

// HARD RULE (design README, Calendar): past slots are never tentative or
// awaiting. A hold that was not confirmed by the time the slot ended can
// no longer happen - the sweeper marks it expired server-side eventually;
// the client degrades it to the muted cancelled bucket immediately,
// regardless of what the data still says.
export function calendarStateOf(
  state: string,
  endsAt: string,
  now: Date = new Date(),
  aiBlocked = false,
): CalendarDisplayState {
  let base = baseCalendarState(state);
  // Blocked-AI gate: with the AI unavailable nothing can be "awaiting your
  // approval" - those holds degrade to tentative (design section 10).
  if (base === 'awaiting' && aiBlocked) base = 'tentative';
  if ((base === 'tentative' || base === 'awaiting') && isPastSlot(endsAt, now)) return 'cancelled';
  return base;
}

// The customer history's outcome buckets (prototype stC/stL maps):
// done/upcoming/noshow/cancelled. A confirmed slot that has ended is
// 'done' even before the sweeper marks it completed, mirroring the
// past-slot degradation above so the sheet and the calendar agree.
export type HistoryBucket = 'done' | 'upcoming' | 'noshow' | 'cancelled';

export function historyBucketOf(state: string, endsAt: string, now: Date = new Date()): HistoryBucket {
  if (state === 'no_show') return 'noshow';
  if (state === 'completed') return 'done';
  const calendar = calendarStateOf(state, endsAt, now);
  if (calendar === 'confirmed') return isPastSlot(endsAt, now) ? 'done' : 'upcoming';
  if (calendar === 'cancelled') return 'cancelled';
  return 'upcoming'; // tentative/awaiting holds still in the future
}

// Stat-tile arithmetic, matching the prototype's CUST records exactly:
// total = done + no-shows + cancelled; upcoming slots are not yet
// countable outcomes (jamal 12+1+1=14, sofia 5+0+1=6 in the source).
// Derived from the SAME rows the history list renders, so the tiles can
// never disagree with the list (checklist 8: "Stats agree with the
// history list").
export interface HistoryStats {
  total: number;
  done: number;
  no: number;
  cancel: number;
}

export function historyStats(bookings: { state: string; ends_at: string }[], now: Date = new Date()): HistoryStats {
  const stats: HistoryStats = { total: 0, done: 0, no: 0, cancel: 0 };
  for (const booking of bookings) {
    const bucket = historyBucketOf(booking.state, booking.ends_at, now);
    if (bucket === 'done') stats.done += 1;
    else if (bucket === 'noshow') stats.no += 1;
    else if (bucket === 'cancelled') stats.cancel += 1;
  }
  stats.total = stats.done + stats.no + stats.cancel;
  return stats;
}
