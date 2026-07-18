import type { ApiClient } from './client';

// Matches services/api's conversation_actions.py exactly (Phase 3d).

export async function takeoverConversation(
  client: ApiClient,
  conversationId: string,
): Promise<{ ai_status: string }> {
  return client.post<{ ai_status: string }>(`/conversations/${conversationId}/takeover`, {});
}

export async function resumeConversation(
  client: ApiClient,
  conversationId: string,
): Promise<{ ai_status: string }> {
  return client.post<{ ai_status: string }>(`/conversations/${conversationId}/resume`, {});
}

export async function sendManualMessage(
  client: ApiClient,
  conversationId: string,
  text: string,
): Promise<{ message_id: string }> {
  return client.post<{ message_id: string }>(`/conversations/${conversationId}/messages`, { text });
}
