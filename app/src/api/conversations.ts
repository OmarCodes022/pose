import type { ApiClient } from './client';

// Matches services/api's conversation_routes.list_conversations exactly.
export type AiStatus = 'auto' | 'paused' | 'manual';

// The kind of a message, mirroring conversationDetail.ConversationMessage.kind.
export type MessageKind = 'text' | 'image' | 'audio' | 'document' | 'system' | 'location';

export interface ConversationSummary {
  conversation_id: string;
  customer_name: string | null;
  last_message_preview: string | null;
  // The kind of the last message, used to label non-text previews in the
  // inbox ("📷 Photo" / "🎤 Voice note" / …). Optional: the backend
  // /conversations summary does NOT yet return this (list_conversations
  // selects only content). Until it does, the inbox falls back to a generic
  // "Attachment" label for empty previews. See list_conversations in
  // services/api/src/api/conversation_routes.py.
  last_message_kind?: MessageKind | null;
  last_message_at: string | null;
  unread_count: number;
  ai_status: AiStatus;
}

interface ConversationsResponse {
  conversations: ConversationSummary[];
}

export async function fetchConversations(client: ApiClient): Promise<ConversationSummary[]> {
  const result = await client.get<ConversationsResponse>('/conversations');
  return result.conversations;
}
