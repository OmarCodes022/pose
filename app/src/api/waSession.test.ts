import { fetchWaSessionStatus, type WaSessionStatus } from './waSession';
import type { ApiClient } from './client';

describe('fetchWaSessionStatus', () => {
  it('fetches a linked session', async () => {
    const status: WaSessionStatus = { phone_number: '+33600000001', status: 'linked', last_seen_at: '2026-01-01T10:00:00Z' };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(status), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchWaSessionStatus(client);

    expect(client.get).toHaveBeenCalledWith('/wa-session');
    expect(result).toEqual(status);
  });

  it('fetches a never-linked session as all nulls', async () => {
    const status: WaSessionStatus = { phone_number: null, status: null, last_seen_at: null };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(status), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchWaSessionStatus(client);

    expect(result).toEqual(status);
  });
});
