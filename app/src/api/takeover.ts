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
  quotedMessageId?: string,
): Promise<{ message_id: string }> {
  // quoted_message_id is our messages.id being quoted (reply). Omitted for a
  // plain send so the payload stays identical to the pre-B1 shape.
  const body = quotedMessageId ? { text, quoted_message_id: quotedMessageId } : { text };
  return client.post<{ message_id: string }>(`/conversations/${conversationId}/messages`, body);
}

export async function sendManualImageMessage(
  client: ApiClient,
  conversationId: string,
  mediaS3Key: string,
  caption: string,
): Promise<{ message_id: string }> {
  return client.post<{ message_id: string }>(`/conversations/${conversationId}/messages`, {
    kind: 'image',
    media_s3_key: mediaS3Key,
    text: caption,
  });
}
