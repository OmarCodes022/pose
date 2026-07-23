import { fetchWaSessionStatus, requestWaSessionLink, type WaSessionStatus } from './waSession';
import type { ApiClient } from './client';

describe('fetchWaSessionStatus', () => {
  it('fetches a linked session', async () => {
    const status: WaSessionStatus = {
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(status), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchWaSessionStatus(client);

    expect(client.get).toHaveBeenCalledWith('/wa-session');
    expect(result).toEqual(status);
  });

  it('fetches a never-linked session as all nulls', async () => {
    const status: WaSessionStatus = { phone_number: null, status: null, last_seen_at: null, qr_code: null, pairing_code: null, pairing_code_created_at: null };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(status), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchWaSessionStatus(client);

    expect(result).toEqual(status);
  });
});

describe('requestWaSessionLink', () => {
  it('posts an empty body to the link endpoint when no phone number is given', async () => {
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue({ status: 'launching' }), patch: jest.fn(), delete: jest.fn() };

    const result = await requestWaSessionLink(client);

    expect(client.post).toHaveBeenCalledWith('/wa-session/link', {});
    expect(result).toEqual({ status: 'launching' });
  });

  it('posts the phone number when given, for pairing-code linking', async () => {
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue({ status: 'launching' }), patch: jest.fn(), delete: jest.fn() };

    const result = await requestWaSessionLink(client, '+33600000001');

    expect(client.post).toHaveBeenCalledWith('/wa-session/link', { phone_number: '+33600000001' });
    expect(result).toEqual({ status: 'launching' });
  });
});
