import { createCognitoTokenRefreshClient, RefreshRejectedError, RefreshUnavailableError } from './refreshTokens';

function fakeFetch(response: { ok: boolean; status?: number; json: () => Promise<unknown> }) {
  return jest.fn().mockResolvedValue(response) as unknown as typeof fetch;
}

describe('createCognitoTokenRefreshClient', () => {
  it('posts a refresh_token grant and returns the new tokens', async () => {
    const fetchFn = fakeFetch({
      ok: true,
      json: async () => ({ access_token: 'new-access', id_token: 'new-id', expires_in: 3600 }),
    });
    const client = createCognitoTokenRefreshClient('example.auth.eu-west-1.amazoncognito.com', 'client-1', fetchFn);

    const result = await client.refresh('refresh-token-abc');

    expect(result).toEqual({ accessToken: 'new-access', idToken: 'new-id', expiresInSeconds: 3600 });
    expect(fetchFn).toHaveBeenCalledWith(
      'https://example.auth.eu-west-1.amazoncognito.com/oauth2/token',
      expect.objectContaining({ method: 'POST' }),
    );
    const [, init] = (fetchFn as jest.Mock).mock.calls[0];
    const body = new URLSearchParams(init.body as string);
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('client_id')).toBe('client-1');
    expect(body.get('refresh_token')).toBe('refresh-token-abc');
  });

  it('throws when cognito rejects the refresh', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 400, json: async () => ({}) });
    const client = createCognitoTokenRefreshClient('example.auth.eu-west-1.amazoncognito.com', 'client-1', fetchFn);

    await expect(client.refresh('bad-token')).rejects.toThrow('400');
  });
});

describe('refresh failure classification', () => {
  it('treats cognito invalid_grant as a rejection that must end the session', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) });
    const client = createCognitoTokenRefreshClient('d.example', 'cid', fetchFn as unknown as typeof fetch);
    await expect(client.refresh('tok')).rejects.toBeInstanceOf(RefreshRejectedError);
  });

  it('treats a server error as transient, not a dead token', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 503, json: async () => ({}) });
    const client = createCognitoTokenRefreshClient('d.example', 'cid', fetchFn as unknown as typeof fetch);
    await expect(client.refresh('tok')).rejects.toBeInstanceOf(RefreshUnavailableError);
  });

  it('treats an unreachable endpoint as transient', async () => {
    const fetchFn = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const client = createCognitoTokenRefreshClient('d.example', 'cid', fetchFn as unknown as typeof fetch);
    await expect(client.refresh('tok')).rejects.toBeInstanceOf(RefreshUnavailableError);
  });
});
