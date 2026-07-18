import { fetchConversations, type ConversationSummary } from './conversations';
import type { ApiClient } from './client';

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
