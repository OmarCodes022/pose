import type { ApiClient } from './client';

// Matches services/api's wa_session_routes.py exactly.
export interface WaSessionStatus {
  phone_number: string | null;
  status: 'linked' | 'connecting' | 'disconnected' | 'banned' | null;
  last_seen_at: string | null;
  qr_code: string | null;
}

export async function fetchWaSessionStatus(client: ApiClient): Promise<WaSessionStatus> {
  return client.get<WaSessionStatus>('/wa-session');
}

// SPEC.md section 15 Phase 4: launches a real per-tenant worker and
// starts the link flow - the QR itself arrives moments later, via a
// live qr_code_ready event or the next /wa-session poll.
export async function requestWaSessionLink(client: ApiClient): Promise<{ status: string }> {
  return client.post<{ status: string }>('/wa-session/link', {});
}
