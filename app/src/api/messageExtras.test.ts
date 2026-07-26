import { forwardMessage, reactToMessage } from './messageExtras';
import type { ApiClient } from './client';

describe('messageExtras', () => {
  it('reactToMessage posts the emoji to the react endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'reacted', emoji: '❤️' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await reactToMessage(client, 'c1', 'm1', '❤️');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages/m1/react', { emoji: '❤️' });
    expect(result).toEqual({ status: 'reacted', emoji: '❤️' });
  });

  it('reactToMessage posts an empty emoji to remove a reaction', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'reacted', emoji: '' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    await reactToMessage(client, 'c1', 'm1', '');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages/m1/react', { emoji: '' });
  });

  it('forwardMessage posts the E.164 target to the forward endpoint', async () => {
    const client: ApiClient = {
      get: jest.fn(),
      post: jest.fn().mockResolvedValue({ status: 'forwarded', to_phone_number: '+33611223344' }),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await forwardMessage(client, 'c1', 'm1', '+33611223344');

    expect(client.post).toHaveBeenCalledWith('/conversations/c1/messages/m1/forward', {
      to_phone_number: '+33611223344',
    });
    expect(result).toEqual({ status: 'forwarded', to_phone_number: '+33611223344' });
  });
});
