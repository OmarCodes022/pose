import type { ApiClient } from './client';

// Matches services/api's wa_session_routes.py exactly.
export interface WaSessionStatus {
  phone_number: string | null;
  status: 'linked' | 'connecting' | 'disconnected' | 'banned' | null;
  last_seen_at: string | null;
  qr_code: string | null;
  pairing_code: string | null;
  // When the current pairing_code was minted (server truth), so the app
  // shows its real remaining validity instead of a mount-reset timer.
  pairing_code_created_at: string | null;
}

export async function fetchWaSessionStatus(client: ApiClient): Promise<WaSessionStatus> {
  return client.get<WaSessionStatus>('/wa-session');
}

// SPEC.md section 15 Phase 4 (revisited): passing a phone number
// switches the worker to WhatsApp's "link with phone number" flow (a
// typed pairing code) instead of a QR code - QR linking needs a
// second screen to display the code while the phone's WhatsApp scans
// it, which does not work when the provider only has the one phone
// the app itself is running on. Either way the code itself arrives
// moments later, via a live qr_code_ready/pairing_code_ready event or
// the next /wa-session poll.
export async function requestWaSessionLink(client: ApiClient, phoneNumber?: string): Promise<{ status: string }> {
  return client.post<{ status: string }>('/wa-session/link', phoneNumber ? { phone_number: phoneNumber } : {});
}

// Tears the session down: stops the worker and clears the stored link, so
// the screen leaves 'linked'/'connecting'. Used by both Disconnect (on a
// live session) and Cancel (aborting an in-flight pairing attempt).
export async function unlinkWaSession(client: ApiClient): Promise<void> {
  return client.delete('/wa-session');
}
