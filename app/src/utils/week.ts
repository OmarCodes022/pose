// Date-key ("YYYY-MM-DD") arithmetic, always done in UTC so a
// calendar date stays the same date regardless of the device's local
// timezone or DST transitions - the same reasoning the pre-existing
// CalendarScreen day-nav helpers already used.
export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(dateKey: string, delta: number): string {
  const next = new Date(`${dateKey}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + delta);
  return toDateKey(next);
}

// Monday-start week, matching the business locale this app ships for
// first (SPEC.md section 2.1: fr default).
export function mondayOfWeek(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  const isoWeekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay(); // 1=Mon..7=Sun
  return addDays(dateKey, -(isoWeekday - 1));
}

export function datesInWeek(mondayDateKey: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(mondayDateKey, i));
}
