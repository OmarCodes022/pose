import { addDays, datesInWeek, mondayOfWeek, toDateKey } from './week';

describe('toDateKey', () => {
  it('formats a Date as YYYY-MM-DD in UTC', () => {
    expect(toDateKey(new Date('2026-03-05T23:00:00Z'))).toBe('2026-03-05');
  });
});

describe('addDays', () => {
  it('adds days without drifting across a month boundary', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('subtracts days', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('mondayOfWeek', () => {
  it('returns the same date when already a Monday', () => {
    // 2026-03-02 is a Monday
    expect(mondayOfWeek('2026-03-02')).toBe('2026-03-02');
  });

  it('returns the preceding Monday for a mid-week date', () => {
    // 2026-03-05 is a Thursday
    expect(mondayOfWeek('2026-03-05')).toBe('2026-03-02');
  });

  it('returns the preceding Monday for a Sunday', () => {
    // 2026-03-08 is a Sunday
    expect(mondayOfWeek('2026-03-08')).toBe('2026-03-02');
  });
});

describe('datesInWeek', () => {
  it('returns the 7 dates starting from the given Monday', () => {
    expect(datesInWeek('2026-03-02')).toEqual([
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
    ]);
  });
});
