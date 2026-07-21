// Matches the events services/api/src/api/notify.py callers publish
// and services/notifier/src/notifier/ws_broadcast.py fans out
// unfiltered (SPEC.md section 10: live inbox/thread + booking
// updates). Pure mapping from an incoming event to the TanStack Query
// keys it should invalidate, kept separate from the WebSocket
// plumbing so it is unit-testable with no socket/hook involved.
export interface LiveEvent {
  event: string;
  payload: Record<string, unknown>;
}

export function queryKeysToInvalidate(message: LiveEvent): unknown[][] {
  switch (message.event) {
    case 'message_created':
    case 'message_updated':
    case 'ai_status_changed':
    case 'confirmation_approval_ready': {
      const conversationId = message.payload.conversation_id;
      const keys: unknown[][] = [['conversations']];
      if (typeof conversationId === 'string') keys.push(['conversation', conversationId]);
      return keys;
    }
    case 'booking_created':
    case 'booking_updated': {
      const bookingId = message.payload.booking_id;
      const keys: unknown[][] = [['bookings']];
      if (typeof bookingId === 'string') keys.push(['booking', bookingId]);
      return keys;
    }
    // SPEC.md section 15 Phase 4: the worker publishes this the moment
    // a fresh QR is ready to scan, so the link screen updates without
    // waiting on its own poll interval. pairing_code_ready is the same
    // thing for the "link with phone number" alternative.
    case 'qr_code_ready':
    case 'pairing_code_ready':
    // SPEC.md section 9.4 ban handling: the session status screen
    // should flip live the moment a disconnect/ban is detected too.
    case 'session_disconnected':
      return [['wa-session']];
    default:
      return [];
  }
}

export function parseLiveEvent(raw: string): LiveEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'event' in parsed &&
      typeof (parsed as { event: unknown }).event === 'string'
    ) {
      const payload = (parsed as { payload?: unknown }).payload;
      return { event: (parsed as { event: string }).event, payload: typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>) : {} };
    }
    return null;
  } catch {
    return null;
  }
}
