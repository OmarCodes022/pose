import type { ApiClient } from './client';

// Matches services/api's conversation_routes.list_conversations exactly.
export type AiStatus = 'auto' | 'paused' | 'manual';

export interface ConversationSummary {
  conversation_id: string;
  customer_name: string | null;
  last_message_preview: string | null;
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
