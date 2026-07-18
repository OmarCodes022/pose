// Pure token-expiry logic (SPEC.md section 8.3's "own the auth", no
// framework magic). No network, no storage - trivially unit testable.

// Refresh a bit before actual expiry so a request never races the
// token expiring mid-flight.
const REFRESH_MARGIN_MS = 60_000;

export function isTokenExpired(expiresAt: number, now: number = Date.now()): boolean {
  return now >= expiresAt;
}

export function needsRefresh(expiresAt: number, now: number = Date.now()): boolean {
  return now >= expiresAt - REFRESH_MARGIN_MS;
}

export function computeExpiresAt(expiresInSeconds: number, now: number = Date.now()): number {
  return now + expiresInSeconds * 1000;
}
