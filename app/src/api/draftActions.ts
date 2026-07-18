import type { ApiClient } from './client';

// Matches services/api's draft_routes.py exactly (Phase 3a).
export interface DraftActionResult {
  status: string;
  action: string;
}

export async function approveDraft(
  client: ApiClient,
  conversationId: string,
  draftId: string,
  bookingId: string,
): Promise<DraftActionResult> {
  return client.post<DraftActionResult>(`/conversations/${conversationId}/drafts/${draftId}/approve`, {
    booking_id: bookingId,
  });
}

export async function rejectDraft(
  client: ApiClient,
  conversationId: string,
  draftId: string,
  bookingId: string,
): Promise<DraftActionResult> {
  return client.post<DraftActionResult>(`/conversations/${conversationId}/drafts/${draftId}/reject`, {
    booking_id: bookingId,
  });
}

export async function proposeDraft(
  client: ApiClient,
  conversationId: string,
  draftId: string,
  bookingId: string,
  newStartsAt: string,
): Promise<DraftActionResult> {
  return client.post<DraftActionResult>(`/conversations/${conversationId}/drafts/${draftId}/propose`, {
    booking_id: bookingId,
    new_starts_at: newStartsAt,
  });
}

export async function regenerateDraft(
  client: ApiClient,
  conversationId: string,
  draftId: string,
  instruction: string,
): Promise<DraftActionResult> {
  return client.post<DraftActionResult>(`/conversations/${conversationId}/drafts/${draftId}/regenerate`, {
    instruction,
  });
}

export async function sendDraft(
  client: ApiClient,
  conversationId: string,
  draftId: string,
  finalText: string,
): Promise<DraftActionResult> {
  return client.post<DraftActionResult>(`/conversations/${conversationId}/drafts/${draftId}/send`, {
    final_text: finalText,
  });
}
