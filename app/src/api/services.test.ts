import { createService, fetchServices, updateService, type Service } from './services';
import type { ApiClient } from './client';

function fullService(overrides: Partial<Service> = {}): Service {
  return {
    service_id: 's1',
    name: 'Massage',
    labels: { fr: { name: 'Massage', desc: '60 minutes' } },
    duration_min: 60,
    buffer_min: 15,
    price_min: 40,
    price_max: 60,
    ai_notes: 'Ask about allergies',
    active: true,
    sort_order: 1,
    ...overrides,
  };
}

describe('fetchServices', () => {
  it('fetches active services by default', async () => {
    const services: Service[] = [fullService()];
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ services }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchServices(client);

    expect(client.get).toHaveBeenCalledWith('/services');
    expect(result).toEqual(services);
  });

  it('includes inactive services when requested', async () => {
    const services: Service[] = [fullService({ active: false })];
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ services }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchServices(client, true);

    expect(client.get).toHaveBeenCalledWith('/services?include_inactive=true');
    expect(result).toEqual(services);
  });

  it('returns an empty array when there are no services', async () => {
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ services: [] }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchServices(client);

    expect(result).toEqual([]);
  });
});

describe('createService', () => {
  it('posts the new service input and returns the created service', async () => {
    const service = fullService();
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(service), patch: jest.fn(), delete: jest.fn() };
    const input = { labels: { fr: { name: 'Massage', desc: '60 minutes' } }, duration_min: 60, buffer_min: 15 };

    const result = await createService(client, input);

    expect(client.post).toHaveBeenCalledWith('/services', input);
    expect(result).toEqual(service);
  });
});

describe('updateService', () => {
  it('patches the provided fields and returns the updated service', async () => {
    const service = fullService({ active: false });
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(service), delete: jest.fn() };

    const result = await updateService(client, 's1', { active: false });

    expect(client.patch).toHaveBeenCalledWith('/services/s1', { active: false });
    expect(result).toEqual(service);
  });
});
