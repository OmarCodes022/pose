import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import * as React from 'react';
import { useAuth } from '../auth/AuthContext';
import { useWebSocketUpdates, type WebSocketFactory, type WebSocketLike } from './useWebSocketUpdates';

jest.mock('../auth/AuthContext');
jest.mock('./wsConfig', () => ({ wsApiUrl: 'wss://example.test/ws' }));

class FakeSocket implements WebSocketLike {
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;

  close() {
    this.closed = true;
  }
}

function Host({ wsFactory }: { wsFactory: WebSocketFactory }) {
  useWebSocketUpdates(wsFactory);
  return null;
}

async function renderHost(wsFactory: WebSocketFactory) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
  const utils = await render(
    React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Host, { wsFactory })),
  );
  return { ...utils, invalidateSpy, queryClient };
}

beforeEach(() => {
  jest.useFakeTimers();
  (useAuth as jest.Mock).mockReturnValue({ status: 'signedIn', accessToken: 'tok1' });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useWebSocketUpdates', () => {
  it('connects with the access token in the url when signed in', async () => {
    const sockets: FakeSocket[] = [];
    const wsFactory = jest.fn((url: string) => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    });

    await renderHost(wsFactory);

    expect(wsFactory).toHaveBeenCalledWith('wss://example.test/ws?token=tok1');
    expect(sockets).toHaveLength(1);
  });

  it('does not connect when not signed in', async () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'loading', accessToken: null });
    const wsFactory = jest.fn(() => new FakeSocket());

    await renderHost(wsFactory);

    expect(wsFactory).not.toHaveBeenCalled();
  });

  it('invalidates the mapped query keys when a message arrives', async () => {
    let socket: FakeSocket | undefined;
    const wsFactory = jest.fn(() => {
      socket = new FakeSocket();
      return socket;
    });

    const { invalidateSpy } = await renderHost(wsFactory);

    await act(async () => {
      socket?.onmessage?.({ data: JSON.stringify({ event: 'message_created', payload: { conversation_id: 'c1' } }) });
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['conversations'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['conversation', 'c1'] });
  });

  it('reconnects after the socket closes', async () => {
    const sockets: FakeSocket[] = [];
    const wsFactory = jest.fn(() => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    });

    await renderHost(wsFactory);
    expect(sockets).toHaveLength(1);

    await act(async () => {
      sockets[0]?.onclose?.();
      jest.advanceTimersByTime(3000);
    });

    expect(sockets).toHaveLength(2);
  });

  it('closes the socket on unmount and does not reconnect', async () => {
    const sockets: FakeSocket[] = [];
    const wsFactory = jest.fn(() => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    });

    const { unmount } = await renderHost(wsFactory);
    await act(async () => {
      unmount();
    });

    expect(sockets[0]?.closed).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(sockets).toHaveLength(1);
  });
});
