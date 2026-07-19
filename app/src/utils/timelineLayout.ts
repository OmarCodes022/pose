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

// Widened to always cover at least a normal business day (7:00-21:00)
// even when there are no bookings yet, but stretched to fit anything
// that starts earlier or runs later so nothing is ever clipped off
// the top or bottom of the grid.
export function timelineHourRange(bookings: BookingSummary[]): { startHour: number; endHour: number } {
  let startHour = 7;
  let endHour = 21;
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
