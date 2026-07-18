import { takeoverConversation, resumeConversation, sendManualMessage } from './takeover';
import type { ApiClient } from './client';

describe('takeover', () => {
  it('takeoverConversation posts an empty body to the takeover endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ ai_status: 'manual' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await takeoverConversation(client, 'c1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/takeover', {});
    expect(result).toEqual({ ai_status: 'manual' });
  });

  it('resumeConversation posts an empty body to the resume endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ ai_status: 'auto' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await resumeConversation(client, 'c1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/resume', {});
    expect(result).toEqual({ ai_status: 'auto' });
  });

  it('sendManualMessage posts text to the messages endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ message_id: 'm1' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await sendManualMessage(client, 'c1', 'On my way, be there in 10.');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages', {
      text: 'On my way, be there in 10.',
    });
    expect(result).toEqual({ message_id: 'm1' });
  });
});
