import { fetchConversationDetail, type ConversationDetail } from './conversationDetail';
import type { ApiClient } from './client';

describe('fetchConversationDetail', () => {
  it('fetches a conversation with messages and a pending draft', async () => {
    const detail: ConversationDetail = {
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        {
          message_id: 'm1',
          author: 'customer',
          kind: 'text',
          content: 'salut',
          sent_at: '2026-01-01T10:00:00+00:00',
          wa_message_id: 'wa1',
          deleted_at: null,
          media_url: null,
          status: 'delivered',
          quoted_wa_message_id: null,
          reactions: [],
        },
      ],
      pending_draft: {
        draft_id: 'd1',
        purpose: 'confirm_approve',
        path_chosen: null,
        booking_id: null,
        text: 'Parfait, merci de votre confirmation !',
        service_label: 'Massage suédois',
        slot_time: '2026-01-01T15:00:00+00:00',
      },
      flow_progress: {
        current_step: 'schedule',
        completed_steps: ['greeting', 'propose_services'],
        steps: [
          { key: 'greeting', required: true },
          { key: 'propose_services', required: true },
          { key: 'schedule', required: true },
        ],
      },
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchConversationDetail(client, 'c1');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/conversations/c1');
  });

  it('fetches a conversation with no pending draft', async () => {
    const detail: ConversationDetail = {
      conversation_id: 'c2',
      customer_id: 'cust2',
      customer_name: null,
      ai_status: 'manual',
      messages: [],
      pending_draft: null,
      flow_progress: { current_step: null, completed_steps: [], steps: [] },
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchConversationDetail(client, 'c2');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/conversations/c2');
  });
});
