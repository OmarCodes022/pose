import type { ApiClient } from './client';

// Matches services/api's service_routes.py exactly.
export interface ServiceLabel {
  name?: string;
  desc?: string;
}

export interface Service {
  service_id: string;
  name: string | null;
  labels: Record<string, ServiceLabel>;
  duration_min: number;
  buffer_min: number;
  price_min: number | null;
  price_max: number | null;
  ai_notes: string | null;
  active: boolean;
  sort_order: number | null;
}

export interface ServiceCreateInput {
  labels: Record<string, ServiceLabel>;
  duration_min: number;
  buffer_min?: number;
  price_min?: number;
  price_max?: number;
  ai_notes?: string;
  sort_order?: number;
}

export interface ServiceUpdateInput {
  labels?: Record<string, ServiceLabel>;
  duration_min?: number;
  buffer_min?: number;
  price_min?: number;
  price_max?: number;
  ai_notes?: string;
  active?: boolean;
  sort_order?: number;
}

export async function fetchServices(client: ApiClient, includeInactive = false): Promise<Service[]> {
  const path = includeInactive ? '/services?include_inactive=true' : '/services';
  const { services } = await client.get<{ services: Service[] }>(path);
  return services;
}

export async function createService(client: ApiClient, input: ServiceCreateInput): Promise<Service> {
  return client.post<Service>('/services', input);
}

export async function deleteService(client: ApiClient, serviceId: string): Promise<void> {
  return client.delete(`/services/${serviceId}`);
}

export async function updateService(client: ApiClient, serviceId: string, input: ServiceUpdateInput): Promise<Service> {
  return client.patch<Service>(`/services/${serviceId}`, input);
}
