import type { BookingSummary } from '../api/bookings';

// SPEC.md section 10.4: "tentative (with overlap stacking) visually
// distinct from confirmed" - two bookings that overlap in time must
// never be rendered on top of one another. Bookings are clustered by
// overlap, then greedily assigned to the first column whose previous
// occupant has already ended (the standard "minimum meeting rooms"
// layout) - every booking in a cluster gets the same columnCount, so
// a 3-way overlap renders as three equal-width columns rather than
// dynamically re-flowing as bookings start/end.
export interface TimelineBlock {
  booking: BookingSummary;
  startMinutes: number;
  durationMinutes: number;
  column: number;
  columnCount: number;
}

// Local (device) time, matching the existing Intl.DateTimeFormat(undefined, ...)
// used elsewhere in this screen to render time labels - the grid
// position and the label next to it must agree.
function minutesSinceMidnightLocal(isoDateTime: string): number {
  const date = new Date(isoDateTime);
  return date.getHours() * 60 + date.getMinutes();
}

export function layoutDayTimeline(bookings: BookingSummary[]): TimelineBlock[] {
  const items = bookings
    .map((booking) => ({
      booking,
      start: minutesSinceMidnightLocal(booking.starts_at),
      end: minutesSinceMidnightLocal(booking.ends_at),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const blocks: TimelineBlock[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -Infinity;

  function flushCluster() {
    if (cluster.length === 0) return;
    const columnEnds: number[] = [];
    const assigned: { item: (typeof items)[number]; column: number }[] = [];
    for (const item of cluster) {
      let column = columnEnds.findIndex((end) => end <= item.start);
      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(item.end);
      } else {
        columnEnds[column] = item.end;
      }
      assigned.push({ item, column });
    }
    const columnCount = columnEnds.length;
    for (const { item, column } of assigned) {
      blocks.push({
        booking: item.booking,
        startMinutes: item.start,
        durationMinutes: item.end - item.start,
        column,
        columnCount,
      });
    }
    cluster = [];
    clusterEnd = -Infinity;
  }

  for (const item of items) {
    if (cluster.length > 0 && item.start >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flushCluster();

  return blocks;
}

// Open/close hours for one weekday, derived from that day's availability
// rules. Hours are 0-24 (24 = end of day). `null` means the studio is
// closed that day (no rules), so callers fall back to a bookings-only
// range.
export interface DayAvailabilityHours {
  openHour: number;
  closeHour: number;
}

function hhmmssToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// Collapse a weekday's availability rules into a single open/close hour
// pair (earliest open, latest close), or null when the day has no rules.
//
// Past-midnight handling: `end_time` can wrap past midnight in the data
// (e.g. open 18:00, close 01:00), and 00:00 means midnight. A close that
// is <= its own open (wrapped) is clamped to end-of-day (hour 24) rather
// than producing a negative/rolled-under range - the day grid stops at
// midnight, so anything past it is treated as running to the day's end.
export function dayAvailabilityHours(
  rules: { start_time: string; end_time: string }[],
): DayAvailabilityHours | null {
  if (rules.length === 0) return null;
  let openMinutes = Infinity;
  let closeMinutes = -Infinity;
  for (const rule of rules) {
    const start = hhmmssToMinutes(rule.start_time);
    let end = hhmmssToMinutes(rule.end_time);
    if (end <= start) end = 24 * 60; // wraps past midnight -> end of day
    openMinutes = Math.min(openMinutes, start);
    closeMinutes = Math.max(closeMinutes, end);
  }
  return {
    openHour: Math.floor(openMinutes / 60),
    closeHour: Math.min(24, Math.ceil(closeMinutes / 60)),
  };
}

// The visible hour range for the day timeline. When the studio's
// availability for that weekday is known, the window spans from the
// opening hour to the closing hour PLUS 3h of tail (capped at midnight),
// so there is room after the last slot. When the day is closed (no
// availability), it falls back to a normal business day (7:00-21:00).
// Either way the range is always unioned with the day's bookings so an
// out-of-hours booking is never clipped off the top or bottom.
export function timelineHourRange(
  bookings: BookingSummary[],
  availability?: DayAvailabilityHours | null,
): { startHour: number; endHour: number } {
  let startHour: number;
  let endHour: number;
  if (availability) {
    startHour = availability.openHour;
    endHour = Math.min(24, availability.closeHour + 3);
  } else {
    startHour = 7;
    endHour = 21;
  }
  for (const booking of bookings) {
    startHour = Math.min(startHour, Math.floor(minutesSinceMidnightLocal(booking.starts_at) / 60));
    endHour = Math.max(endHour, Math.ceil(minutesSinceMidnightLocal(booking.ends_at) / 60));
  }
  return { startHour, endHour };
}

// The local calendar date a booking's start time falls on - used to
// group a week's bookings by day column. Local, not UTC, so a
// booking lines up with the same day its time-of-day position is
// drawn under in DayTimeline/WeekTimeline.
export function localDateKeyOf(isoDateTime: string): string {
  const date = new Date(isoDateTime);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
