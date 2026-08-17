import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApiClient } from './client';
import { useApiClient } from './useApiClient';

// Matches services/api's conversation_routes.list_conversations exactly.
export type AiStatus = 'auto' | 'paused' | 'manual';

// The kind of a message, mirroring conversationDetail.ConversationMessage.kind.
export type MessageKind = 'text' | 'image' | 'audio' | 'document' | 'system' | 'location';

export interface ConversationSummary {
  conversation_id: string;
  customer_name: string | null;
  // The contact's phone number, always returned by the API. Used as the
  // last-resort display name so a row never shows a dead "Unknown": the
  // name resolves contact name -> WhatsApp name -> number (server-side),
  // and this is the client-side guard for the same fallback.
  phone_number?: string | null;
  last_message_preview: string | null;
  // The kind of the last message, used to label non-text previews in the
  // inbox ("Photo" / "Voice note" / …, no emoji). Optional: the backend
  // /conversations summary does NOT yet return this (list_conversations
  // selects only content). Until it does, the inbox falls back to a generic
  // "Attachment" label for empty previews. See list_conversations in
  // services/api/src/api/conversation_routes.py.
  last_message_kind?: MessageKind | null;
  // Media enrichment for the inbox preview, added by the parallel backend
  // work on the /conversations summary (both optional/nullable, absent from
  // the currently-deployed API): the voice-note length in seconds (shown as
  // "m:ss" instead of a bare "Voice note") and a document's file name (shown
  // in place of the generic "Document" label). See list_conversations in
  // services/api/src/api/conversation_routes.py.
  last_message_duration_sec?: number | null;
  last_message_filename?: string | null;
  // Read-receipt data for the row's WhatsApp-style seen ticks next to the
  // time: whether my/the AI's message was the last one, and its delivery
  // status. Optional: the currently-deployed /conversations summary does
  // NOT return these yet, so the inbox renders no ticks until the backend
  // ships them. See list_conversations in
  // services/api/src/api/conversation_routes.py.
  last_message_from_me?: boolean | null;
  last_message_status?: 'sent' | 'delivered' | 'read' | null;
  last_message_at: string | null;
  unread_count: number;
  ai_status: AiStatus;
  // Per-conversation flags being added by the parallel backend work
  // (absent from the currently-deployed API, hence optional): an explicit
  // approval signal plus the four inbox row actions. `unread_marked` is a
  // manual mark-unread/read override on top of unread_count.
  needs_approval?: boolean | null;
  pinned?: boolean | null;
  muted?: boolean | null;
  archived?: boolean | null;
  unread_marked?: boolean | null;
}

interface ConversationsResponse {
  conversations: ConversationSummary[];
}

export async function fetchConversations(client: ApiClient): Promise<ConversationSummary[]> {
  const result = await client.get<ConversationsResponse>('/conversations');
  return result.conversations;
}

// ---------------------------------------------------------------------------
// Conversation flags (pin / mute / archive / mark-unread), per the backend
// contract being built in parallel: PATCH /conversations/{id} accepts a
// partial set of these booleans. Until that backend ships the PATCH may be
// rejected; the mutation below applies the change optimistically to the
// ['conversations'] cache and rolls it back on error, so the UI behaves
// correctly either way.

export interface ConversationFlagsPatch {
  pinned?: boolean;
  muted?: boolean;
  archived?: boolean;
  unread_marked?: boolean;
}

export async function updateConversationFlags(
  client: ApiClient,
  conversationId: string,
  patch: ConversationFlagsPatch,
): Promise<void> {
  await client.patch<unknown>(`/conversations/${conversationId}`, patch);
}

interface ConversationFlagsVars {
  conversationId: string;
  patch: ConversationFlagsPatch;
}

export function useConversationFlagsMutation() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ conversationId, patch }: ConversationFlagsVars) =>
      updateConversationFlags(client, conversationId, patch),
    onMutate: async ({ conversationId, patch }: ConversationFlagsVars) => {
      await queryClient.cancelQueries({ queryKey: ['conversations'] });
      const previous = queryClient.getQueryData<ConversationSummary[]>(['conversations']);
      queryClient.setQueryData<ConversationSummary[]>(['conversations'], (rows) =>
        rows?.map((row) => (row.conversation_id === conversationId ? { ...row, ...patch } : row)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(['conversations'], context.previous);
      }
    },
  });
}
