import { fetchServices, type Service } from './services';
import type { ApiClient } from './client';

describe('fetchServices', () => {
  it('fetches and unwraps the services envelope', async () => {
    const services: Service[] = [{ service_id: 's1', name: 'Massage', duration_min: 60, buffer_min: 15 }];
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ services }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchServices(client);

    expect(client.get).toHaveBeenCalledWith('/services');
    expect(result).toEqual(services);
  });

  it('returns an empty array when there are no active services', async () => {
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ services: [] }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchServices(client);

    expect(result).toEqual([]);
  });
});
