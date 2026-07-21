import { parseLiveEvent, queryKeysToInvalidate } from './liveEvents';

describe('queryKeysToInvalidate', () => {
  it.each(['message_created', 'message_updated', 'ai_status_changed', 'confirmation_approval_ready'])(
    'invalidates the conversation and the inbox list for %s',
    (event) => {
      expect(queryKeysToInvalidate({ event, payload: { conversation_id: 'c1' } })).toEqual([
        ['conversations'],
        ['conversation', 'c1'],
      ]);
    },
  );

  it('still invalidates the inbox list when conversation_id is missing', () => {
    expect(queryKeysToInvalidate({ event: 'message_created', payload: {} })).toEqual([['conversations']]);
  });

  it.each(['booking_created', 'booking_updated'])('invalidates the booking and the bookings list for %s', (event) => {
    expect(queryKeysToInvalidate({ event, payload: { booking_id: 'b1' } })).toEqual([['bookings'], ['booking', 'b1']]);
  });

  it('invalidates the wa-session query for qr_code_ready', () => {
    expect(queryKeysToInvalidate({ event: 'qr_code_ready', payload: { qr_code: 'raw-qr-string' } })).toEqual([['wa-session']]);
  });

  it('invalidates the wa-session query for pairing_code_ready', () => {
    expect(queryKeysToInvalidate({ event: 'pairing_code_ready', payload: { pairing_code: 'ABCD1234' } })).toEqual([['wa-session']]);
  });

  it('invalidates the wa-session query for session_disconnected', () => {
    expect(queryKeysToInvalidate({ event: 'session_disconnected', payload: { status: 'banned' } })).toEqual([['wa-session']]);
  });

  it('returns no keys for an unrecognized event', () => {
    expect(queryKeysToInvalidate({ event: 'some_future_event', payload: {} })).toEqual([]);
  });
});

describe('parseLiveEvent', () => {
  it('parses a well-formed event', () => {
    expect(parseLiveEvent('{"event": "message_created", "payload": {"conversation_id": "c1"}}')).toEqual({
      event: 'message_created',
      payload: { conversation_id: 'c1' },
    });
  });

  it('defaults payload to an empty object when absent', () => {
    expect(parseLiveEvent('{"event": "message_created"}')).toEqual({ event: 'message_created', payload: {} });
  });

  it('returns null for invalid JSON', () => {
    expect(parseLiveEvent('not json')).toBeNull();
  });

  it('returns null when event is missing', () => {
    expect(parseLiveEvent('{"payload": {}}')).toBeNull();
  });
});
