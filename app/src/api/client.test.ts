import { ApiError, createApiClient } from './client';

function fakeFetch(response: { ok: boolean; status?: number; json: () => Promise<unknown> }) {
  return jest.fn().mockResolvedValue(response) as unknown as typeof fetch;
}

describe('createApiClient', () => {
  it('sends a bearer token when one is available', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({ ok: true }) });
    const client = createApiClient('https://api.example.com', () => 'token-123', fetchFn);

    await client.get('/conversations');

    expect(fetchFn).toHaveBeenCalledWith('https://api.example.com/conversations', {
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('sends no authorization header when there is no token', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({ ok: true }) });
    const client = createApiClient('https://api.example.com', () => null, fetchFn);

    await client.get('/conversations');

    expect(fetchFn).toHaveBeenCalledWith('https://api.example.com/conversations', { headers: {} });
  });

  it('returns the parsed JSON body on success', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({ conversations: [] }) });
    const client = createApiClient('https://api.example.com', () => 'token', fetchFn);

    const result = await client.get('/conversations');

    expect(result).toEqual({ conversations: [] });
  });

  it('throws ApiError with the status code on a non-ok response', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 403, json: async () => ({}) });
    const client = createApiClient('https://api.example.com', () => 'token', fetchFn);

    await expect(client.get('/conversations')).rejects.toThrow(ApiError);
    await expect(client.get('/conversations')).rejects.toMatchObject({ status: 403 });
  });
});
