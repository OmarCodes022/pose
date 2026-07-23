import { computeExpiresAt, isTokenExpired, msUntilRefresh, needsRefresh } from './tokenExpiry';

describe('isTokenExpired', () => {
  it('is false before expiry', () => {
    expect(isTokenExpired(2000, 1000)).toBe(false);
  });

  it('is true at or after expiry', () => {
    expect(isTokenExpired(1000, 1000)).toBe(true);
    expect(isTokenExpired(1000, 1500)).toBe(true);
  });
});

describe('needsRefresh', () => {
  it('is false well before expiry', () => {
    expect(needsRefresh(100_000, 0)).toBe(false);
  });

  it('is true within the refresh margin before expiry', () => {
    expect(needsRefresh(100_000, 99_500)).toBe(true);
  });

  it('is true once already expired', () => {
    expect(needsRefresh(100_000, 200_000)).toBe(true);
  });
});

describe('computeExpiresAt', () => {
  it('adds the expiry window in seconds to now, in milliseconds', () => {
    expect(computeExpiresAt(3600, 1_000_000)).toBe(1_000_000 + 3600 * 1000);
  });
});

describe('msUntilRefresh', () => {
  it('is the time until the refresh margin before expiry', () => {
    // 60s margin: a token expiring at 100_000 from now=0 refreshes at 40_000.
    expect(msUntilRefresh(100_000, 0)).toBe(40_000);
  });

  it('is zero (refresh now) once already within the margin', () => {
    expect(msUntilRefresh(100_000, 50_000)).toBe(0);
    expect(msUntilRefresh(100_000, 200_000)).toBe(0);
  });
});
