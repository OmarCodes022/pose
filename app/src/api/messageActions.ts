import type { ApiClient } from './client';

// Matches services/api's message_edit_routes.py exactly (SPEC.md section 10.2).

export async function editMessage(
  client: ApiClient,
  conversationId: string,
  messageId: string,
  text: string,
): Promise<{ status: string }> {
  return client.patch<{ status: string }>(`/conversations/${conversationId}/messages/${messageId}`, { text });
}

export async function deleteMessage(client: ApiClient, conversationId: string, messageId: string): Promise<void> {
  return client.delete(`/conversations/${conversationId}/messages/${messageId}`);
}
