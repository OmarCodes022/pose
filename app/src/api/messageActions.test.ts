import { deleteMessage, editMessage } from './messageActions';
import type { ApiClient } from './client';

describe('messageActions', () => {
  it('editMessage patches the new text to the message endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn().mockResolvedValue({ status: 'edited' }),
      delete: jest.fn(),
    };

    const result = await editMessage(client, 'c1', 'm1', 'corrected text');

    expect(client.patch).toHaveBeenCalledWith('/conversations/c1/messages/m1', { text: 'corrected text' });
    expect(result).toEqual({ status: 'edited' });
  });

  it('deleteMessage deletes the message endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    await deleteMessage(client, 'c1', 'm1');

    expect(client.delete).toHaveBeenCalledWith('/conversations/c1/messages/m1');
  });
});
