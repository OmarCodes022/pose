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

type FetchFn = typeof fetch;

export function createCognitoTokenRefreshClient(
  domain: string,
  clientId: string,
  fetchFn: FetchFn = fetch,
): TokenRefreshClient {
  return {
    async refresh(refreshToken: string): Promise<RefreshResult> {
      const response = await fetchFn(`https://${domain}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: refreshToken,
        }).toString(),
      });

      if (!response.ok) {
        throw new Error(`token refresh failed with status ${response.status}`);
      }

      const body = (await response.json()) as { access_token: string; id_token: string; expires_in: number };
      return { accessToken: body.access_token, idToken: body.id_token, expiresInSeconds: body.expires_in };
    },
  };
}
