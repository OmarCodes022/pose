import type { ApiClient } from './client';

// Matches services/api's service_routes.py exactly.
export interface Service {
  service_id: string;
  name: string | null;
  duration_min: number;
  buffer_min: number;
}

export async function fetchServices(client: ApiClient): Promise<Service[]> {
  const { services } = await client.get<{ services: Service[] }>('/services');
  return services;
}
