// Cognito refresh-token grant (SPEC.md section 8.3). fetchFn is
// injected so this is testable with a fake - no real network in tests.

export interface RefreshResult {
  accessToken: string;
  idToken: string;
  expiresInSeconds: number;
}

export interface TokenRefreshClient {
  refresh(refreshToken: string): Promise<RefreshResult>;
}

/** Cognito refused the refresh token itself: revoked, expired, or signed
 * out elsewhere. Nothing will fix it but signing in again. */
export class RefreshRejectedError extends Error {
  readonly kind = 'rejected' as const;
}

/** The token endpoint could not be reached or failed transiently (offline,
 * DNS, timeout, 5xx, throttling). The refresh token is probably fine, so
 * the session must be kept and the refresh retried. Treating this as a
 * dead token is what silently signed users out after a cold start. */
export class RefreshUnavailableError extends Error {
  readonly kind = 'unavailable' as const;
}

type FetchFn = typeof fetch;

export function createCognitoTokenRefreshClient(
  domain: string,
  clientId: string,
  fetchFn: FetchFn = fetch,
): TokenRefreshClient {
  return {
    async refresh(refreshToken: string): Promise<RefreshResult> {
      let response: Response;
      try {
        response = await fetchFn(`https://${domain}/oauth2/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: clientId,
            refresh_token: refreshToken,
          }).toString(),
        });
      } catch (cause) {
        // fetch only rejects when the request never got an answer.
        throw new RefreshUnavailableError(`could not reach the token endpoint: ${String(cause)}`);
      }

      if (!response.ok) {
        // Only Cognito's own "this grant is no good" verdict may end a
        // session. Everything else (5xx, throttling, a captive portal
        // returning HTML) is transient, and signing out on it loses a
        // perfectly good 30-day refresh token.
        const oauthError = await response
          .json()
          .then((body: { error?: string }) => body?.error)
          .catch(() => undefined);
        if (response.status === 400 && oauthError === 'invalid_grant') {
          throw new RefreshRejectedError('refresh token was rejected (revoked or expired)');
        }
        throw new RefreshUnavailableError(`token refresh failed with status ${response.status}`);
      }

      const body = (await response.json()) as { access_token: string; id_token: string; expires_in: number };
      return { accessToken: body.access_token, idToken: body.id_token, expiresInSeconds: body.expires_in };
    },
  };
}
