import type { ApiClient } from './client';

// A single reaction on a message. `actor` is 'agent' for our own reaction
// (the one the msgMenu toggles) or 'customer' for the customer's.
export interface MessageReaction {
  actor: string;
  emoji: string;
}

// WhatsApp delivery state for our outbound messages. null for inbound or
// not-yet-reported messages.
export type MessageStatus = 'sent' | 'delivered' | 'read' | 'failed' | null;

// Matches services/api's conversation_routes.fetch_conversation_detail exactly.
export interface ConversationMessage {
  message_id: string;
  author: 'customer' | 'agent' | 'provider';
  kind: 'text' | 'image' | 'audio' | 'document' | 'system' | 'location';
  content: string | null;
  sent_at: string;
  wa_message_id: string | null;
  deleted_at: string | null;
  media_url: string | null;
  // B1 messaging extras.
  status: MessageStatus;
  quoted_wa_message_id: string | null;
  reactions: MessageReaction[];
}

export interface PendingDraft {
  draft_id: string;
  purpose: string;
  path_chosen: 'approve' | 'reject' | 'propose' | null;
  booking_id: string | null;
  text: string;
  // The confirmation-request chip ("Suédois · 15:00"): the booked service's
  // display name and the slot start (ISO), both nullable when the draft has
  // no booking. Returned by the backend since the approval-card work; typed
  // here so the card can render them.
  service_label: string | null;
  slot_time: string | null;
}

export interface FlowStepInfo {
  key: string;
  required: boolean;
}

export interface FlowProgress {
  current_step: string | null;
  completed_steps: string[];
  steps: FlowStepInfo[];
}

export interface ConversationDetail {
  conversation_id: string;
  customer_id: string;
  customer_name: string | null;
  ai_status: 'auto' | 'paused' | 'manual';
  messages: ConversationMessage[];
  pending_draft: PendingDraft | null;
  flow_progress: FlowProgress;
}

export async function fetchConversationDetail(client: ApiClient, conversationId: string): Promise<ConversationDetail> {
  return client.get<ConversationDetail>(`/conversations/${conversationId}`);
}
