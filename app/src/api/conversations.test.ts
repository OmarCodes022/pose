import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';
import {
  fetchConversations,
  updateConversationFlags,
  useConversationFlagsMutation,
  type ConversationSummary,
} from './conversations';
import type { ApiClient } from './client';
import { useApiClient } from './useApiClient';

jest.mock('./useApiClient');

describe('fetchConversations', () => {
  it('unwraps the conversations array from the response envelope', async () => {
    const summary: ConversationSummary = {
      conversation_id: 'c1',
      customer_name: 'Jamal',
      last_message_preview: 'dispo demain ?',
      last_message_at: '2026-01-01T10:00:00Z',
      unread_count: 2,
      ai_status: 'auto',
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue({ conversations: [summary] }), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchConversations(client);

    expect(result).toEqual([summary]);
    expect(client.get).toHaveBeenCalledWith('/conversations');
  });
});

describe('updateConversationFlags', () => {
  it('PATCHes the partial flags to /conversations/{id}', async () => {
    const patch = jest.fn().mockResolvedValue({});
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch, delete: jest.fn() };

    await updateConversationFlags(client, 'c1', { pinned: true, unread_marked: false });

    expect(patch).toHaveBeenCalledWith('/conversations/c1', { pinned: true, unread_marked: false });
  });
});

describe('useConversationFlagsMutation', () => {
  const row: ConversationSummary = {
    conversation_id: 'c1',
    customer_name: 'Jamal',
    last_message_preview: null,
    last_message_at: null,
    unread_count: 0,
    ai_status: 'auto',
  };

  async function setup(patchImpl: jest.Mock) {
    // gcTime must be non-zero: the seeded ['conversations'] query has no
    // observer here, and a 0 gcTime garbage-collects it before onMutate
    // reads it. Infinity also means no pending gc timers to leak.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
    });
    queryClient.setQueryData<ConversationSummary[]>(['conversations'], [row]);
    (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: patchImpl, delete: jest.fn() });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    const rendered = await renderHook(() => useConversationFlagsMutation(), { wrapper });
    const cached = () => queryClient.getQueryData<ConversationSummary[]>(['conversations'])![0];
    return { queryClient, rendered, cached };
  }

  it('optimistically applies the patch to the cached row', async () => {
    const { rendered, cached, queryClient } = await setup(jest.fn().mockResolvedValue({}));

    await act(async () => {
      rendered.result.current.mutate({ conversationId: 'c1', patch: { pinned: true, muted: true } });
    });

    await waitFor(() => expect(cached().pinned).toBe(true));
    expect(cached().muted).toBe(true);
    queryClient.clear();
  });

  it('rolls the cache back when the backend rejects the PATCH', async () => {
    let rejectPatch!: (e: Error) => void;
    const patch = jest.fn(() => new Promise((_resolve, reject) => { rejectPatch = reject; }));
    const { rendered, cached, queryClient } = await setup(patch as jest.Mock);

    await act(async () => {
      rendered.result.current.mutate({ conversationId: 'c1', patch: { archived: true } });
    });
    await waitFor(() => expect(cached().archived).toBe(true));

    await act(async () => {
      rejectPatch(new Error('not deployed yet'));
    });

    await waitFor(() => expect(cached().archived).toBeUndefined());
    queryClient.clear();
  });
});
