import { takeoverConversation, resumeConversation, sendManualImageMessage, sendManualMessage } from './takeover';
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

  it('sendManualMessage includes quoted_message_id when replying to a message', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ message_id: 'm3' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    await sendManualMessage(client, 'c1', 'oui 15h', 'quoted-1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages', {
      text: 'oui 15h',
      quoted_message_id: 'quoted-1',
    });
  });

  it('sendManualImageMessage posts kind, media_s3_key and caption to the messages endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ message_id: 'm2' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await sendManualImageMessage(client, 'c1', 'tenants/t1/outbound/img1', 'voici la photo');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages', {
      kind: 'image',
      media_s3_key: 'tenants/t1/outbound/img1',
      text: 'voici la photo',
    });
    expect(result).toEqual({ message_id: 'm2' });
  });
});
