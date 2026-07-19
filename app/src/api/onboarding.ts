import type { ApiClient } from './client';
import type { TenantSettings } from './tenant';

// Matches services/api's onboarding_routes.py exactly (SPEC.md section 15 Phase 4).
export interface CreateTenantInput {
  business_name: string;
  languages: string[];
  default_language: string;
  timezone: string;
}

export async function createTenant(client: ApiClient, input: CreateTenantInput): Promise<TenantSettings> {
  return client.post<TenantSettings>('/tenants', input);
}
