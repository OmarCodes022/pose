import { markConversationRead } from './read';
import type { ApiClient } from './client';

describe('markConversationRead', () => {
  it('posts an empty body to the conversation read endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({}),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    await markConversationRead(client, 'c1');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/read', {});
  });
});
