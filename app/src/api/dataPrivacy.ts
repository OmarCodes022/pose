import type { ApiClient } from './client';

// Matches services/api's export_routes.py exactly. The export shape
// is a big nested document the app never inspects field by field -
// it is fetched and handed straight to the OS share sheet - so it is
// typed loosely rather than modeling every table.
export type TenantExport = Record<string, unknown>;

export async function fetchTenantExport(client: ApiClient): Promise<TenantExport> {
  return client.get<TenantExport>('/export');
}

export async function requestDataDeletion(client: ApiClient, confirmBusinessName: string): Promise<void> {
  await client.post('/data-deletion', { confirm_business_name: confirmBusinessName });
}
