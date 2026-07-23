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

// How long to wait before proactively refreshing a still-valid token,
// so the app never sits on an expired token while foregrounded (the
// "Could not load your account" 401 wall after ~1h). Clamped to >= 0
// so an already-past-margin token refreshes immediately rather than
// scheduling a negative, effectively-instant-but-confusing timeout.
export function msUntilRefresh(expiresAt: number, now: number = Date.now()): number {
  return Math.max(0, expiresAt - REFRESH_MARGIN_MS - now);
}
