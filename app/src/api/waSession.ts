import type { ApiClient } from './client';

// Matches services/api's wa_session_routes.py exactly.
export interface WaSessionStatus {
  phone_number: string | null;
  status: 'linked' | 'connecting' | 'disconnected' | 'banned' | null;
  last_seen_at: string | null;
}

export async function fetchWaSessionStatus(client: ApiClient): Promise<WaSessionStatus> {
  return client.get<WaSessionStatus>('/wa-session');
}
