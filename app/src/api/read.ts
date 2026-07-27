import type { ApiClient } from './client';

// Marks every message in a conversation as read (clears its unread_count).
// The backend implements POST /conversations/{id}/read (idempotent); the app
// calls this on opening a conversation, mirroring WhatsApp's mark-on-open.
export async function markConversationRead(client: ApiClient, conversationId: string): Promise<void> {
  await client.post<unknown>(`/conversations/${conversationId}/read`, {});
}
