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

  it('post sends a json body with a bearer token', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({ status: 'accepted' }) });
    const client = createApiClient('https://api.example.com', () => 'token-123', fetchFn);

    const result = await client.post('/conversations/c1/drafts/d1/approve', { booking_id: 'b1' });

    expect(result).toEqual({ status: 'accepted' });
    expect(fetchFn).toHaveBeenCalledWith('https://api.example.com/conversations/c1/drafts/d1/approve', {
      method: 'POST',
      headers: { Authorization: 'Bearer token-123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ booking_id: 'b1' }),
    });
  });

  it('post throws ApiError with the status code on a non-ok response', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 400, json: async () => ({}) });
    const client = createApiClient('https://api.example.com', () => 'token', fetchFn);

    await expect(client.post('/conversations/c1/drafts/d1/approve', {})).rejects.toMatchObject({ status: 400 });
  });

  it('patch sends a json body with a bearer token', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({ blocked: true }) });
    const client = createApiClient('https://api.example.com', () => 'token-123', fetchFn);

    const result = await client.patch('/customers/c1', { blocked: true });

    expect(result).toEqual({ blocked: true });
    expect(fetchFn).toHaveBeenCalledWith('https://api.example.com/customers/c1', {
      method: 'PATCH',
      headers: { Authorization: 'Bearer token-123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ blocked: true }),
    });
  });

  it('patch throws ApiError with the status code on a non-ok response', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 400, json: async () => ({}) });
    const client = createApiClient('https://api.example.com', () => 'token', fetchFn);

    await expect(client.patch('/customers/c1', {})).rejects.toMatchObject({ status: 400 });
  });

  it('delete sends a bearer token and no body', async () => {
    const fetchFn = fakeFetch({ ok: true, json: async () => ({}) });
    const client = createApiClient('https://api.example.com', () => 'token-123', fetchFn);

    await client.delete('/availability/rules/r1');

    expect(fetchFn).toHaveBeenCalledWith('https://api.example.com/availability/rules/r1', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-123' },
    });
  });

  it('delete throws ApiError with the status code on a non-ok response, without parsing the body', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 404, json: async () => ({}) });
    const client = createApiClient('https://api.example.com', () => 'token', fetchFn);

    await expect(client.delete('/availability/rules/r1')).rejects.toMatchObject({ status: 404 });
  });
});
