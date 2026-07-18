import type { ApiClient } from './client';

// Matches services/api's conversation_routes.fetch_conversation_detail exactly.
export interface ConversationMessage {
  message_id: string;
  author: 'customer' | 'agent' | 'provider';
  kind: 'text' | 'image' | 'audio' | 'document';
  content: string | null;
  sent_at: string;
}

export interface PendingDraft {
  draft_id: string;
  purpose: string;
  path_chosen: 'approve' | 'reject' | 'propose' | null;
  booking_id: string | null;
  text: string;
}

export interface ConversationDetail {
  conversation_id: string;
  customer_name: string | null;
  ai_status: 'auto' | 'paused' | 'manual';
  messages: ConversationMessage[];
  pending_draft: PendingDraft | null;
}

export async function fetchConversationDetail(client: ApiClient, conversationId: string): Promise<ConversationDetail> {
  return client.get<ConversationDetail>(`/conversations/${conversationId}`);
}
