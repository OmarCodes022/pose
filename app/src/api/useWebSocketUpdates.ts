import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useAuth } from '../auth/AuthContext';
import { parseLiveEvent, queryKeysToInvalidate } from './liveEvents';
import { wsApiUrl } from './wsConfig';

const RECONNECT_DELAY_MS = 3000;

// Structural, not the concrete WebSocket type, so a real WebSocket
// satisfies it and a plain fake satisfies it in tests - same posture
// as ApiClient's injectable fetchFn.
export interface WebSocketLike {
  onmessage: ((event: { data: string }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

// The real WebSocket's onmessage/onclose/onerror types are stricter
// (a full MessageEvent, not just {data}) - a real WebSocket always
// structurally satisfies WebSocketLike at runtime, TS variance on
// function parameter types is just being conservative here.
const defaultWebSocketFactory: WebSocketFactory = (url) => new WebSocket(url) as unknown as WebSocketLike;

// SPEC.md section 10: live inbox/thread + booking updates. Mounted
// once near the app root (App.tsx) so it stays connected regardless
// of which screen is focused - every screen just keeps reading
// TanStack Query state as normal, invalidated here instead of by a
// manual refetch-on-focus.
export function useWebSocketUpdates(wsFactory: WebSocketFactory = defaultWebSocketFactory): void {
  const { status, accessToken } = useAuth();
  const queryClient = useQueryClient();
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (status !== 'signedIn' || !accessToken || !wsApiUrl) {
      return undefined;
    }

    let cancelled = false;
    let socket: WebSocketLike | null = null;

    function connect() {
      if (cancelled) return;
      socket = wsFactory(`${wsApiUrl}?token=${encodeURIComponent(accessToken as string)}`);

      socket.onmessage = (event) => {
        const message = parseLiveEvent(event.data);
        if (!message) return;
        for (const queryKey of queryKeysToInvalidate(message)) {
          void queryClient.invalidateQueries({ queryKey });
        }
      };

      socket.onclose = () => {
        if (!cancelled) {
          reconnectTimerRef.current = setTimeout(connect, RECONNECT_DELAY_MS);
        }
      };

      socket.onerror = () => {
        socket?.close();
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      socket?.close();
    };
  }, [status, accessToken, queryClient, wsFactory]);
}
