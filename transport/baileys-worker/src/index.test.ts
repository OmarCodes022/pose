import { describe, expect, it } from 'vitest';
import {
  classifyDisconnect,
  computeBackoffMs,
  makeConnectionStatusHandler,
  makeInboundForwarder,
  makeOutboundDispatchHandler,
  makePairingCodeHandler,
  makeQrCodeHandler,
  MAX_RECONNECT_ATTEMPTS,
  reportedConnectionState,
  shouldReconnect,
} from './index.js';
import type { InboundEnvelope, NotifEventEnvelope, OutboundEnvelope, SendResultEnvelope } from './queue.js';
import type { SessionStatus } from './session-store.js';
import type { InboundMessage, OutboundMessage, QrCodeEvent } from './transport.js';

describe('makeInboundForwarder', () => {
  it('translates an InboundMessage into an InboundEnvelope and publishes it', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    const message: InboundMessage = {
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'salut',
      sentAt: '2026-01-01T00:00:00Z',
    };
    await forward(message);
    expect(published).toEqual([
      { tenant_id: 't1', from_phone_number: '+33600000001', wa_message_id: 'wa1', kind: 'text', content: 'salut', media_s3_key: undefined, sent_at: '2026-01-01T00:00:00Z' },
    ]);
  });

  it('defaults content to an empty string for non-text messages and carries the mediaS3Key through', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'image',
      mediaS3Key: 'tenants/t1/inbound/wa1',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.content).toBe('');
    expect(published[0]?.media_s3_key).toBe('tenants/t1/inbound/wa1');
  });

  it('does not forward reactions, which are not yet classified as a real kind', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'reaction',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published).toEqual([]);
  });
});

describe('makeConnectionStatusHandler', () => {
  it('maps the connection event state onto session status for the given tenant', async () => {
    const updates: [string, SessionStatus][] = [];
    const published: NotifEventEnvelope[] = [];
    const handle = makeConnectionStatusHandler(
      async (tenantId, status) => {
        updates.push([tenantId, status]);
      },
      async (event) => {
        published.push(event);
      },
      't1',
    );
    await handle({ tenantId: 't1', state: 'linked', at: '2026-01-01T00:00:00Z' });
    expect(updates).toEqual([['t1', 'linked']]);
    expect(published).toEqual([]);
  });

  it.each(['disconnected', 'banned'] as const)('publishes session_disconnected when the state becomes %s', async (state) => {
    const published: NotifEventEnvelope[] = [];
    const handle = makeConnectionStatusHandler(
      async () => {},
      async (event) => {
        published.push(event);
      },
      't1',
    );
    await handle({ tenantId: 't1', state, at: '2026-01-01T00:00:00Z' });
    expect(published).toEqual([{ tenant_id: 't1', event: 'session_disconnected', payload: { status: state } }]);
  });

  it('does not publish session_disconnected for connecting', async () => {
    const published: NotifEventEnvelope[] = [];
    const handle = makeConnectionStatusHandler(
      async () => {},
      async (event) => {
        published.push(event);
      },
      't1',
    );
    await handle({ tenantId: 't1', state: 'connecting', at: '2026-01-01T00:00:00Z' });
    expect(published).toEqual([]);
  });
});

describe('makeQrCodeHandler', () => {
  it('persists the qr code and publishes qr_code_ready', async () => {
    const updates: [string, string][] = [];
    const published: NotifEventEnvelope[] = [];
    const handle = makeQrCodeHandler(
      async (tenantId, qrCode) => {
        updates.push([tenantId, qrCode]);
      },
      async (event) => {
        published.push(event);
      },
      't1',
    );

    const qrEvent: QrCodeEvent = { tenantId: 't1', qrCode: 'raw-qr-string', at: '2026-01-01T00:00:00Z' };
    await handle(qrEvent);

    expect(updates).toEqual([['t1', 'raw-qr-string']]);
    expect(published).toEqual([{ tenant_id: 't1', event: 'qr_code_ready', payload: { qr_code: 'raw-qr-string' } }]);
  });
});

describe('makePairingCodeHandler', () => {
  it('persists the pairing code and publishes pairing_code_ready', async () => {
    const updates: [string, string][] = [];
    const published: NotifEventEnvelope[] = [];
    const handle = makePairingCodeHandler(
      async (tenantId, pairingCode) => {
        updates.push([tenantId, pairingCode]);
      },
      async (event) => {
        published.push(event);
      },
      't1',
    );

    await handle('ABCD1234');

    expect(updates).toEqual([['t1', 'ABCD1234']]);
    expect(published).toEqual([{ tenant_id: 't1', event: 'pairing_code_ready', payload: { pairing_code: 'ABCD1234' } }]);
  });
});

describe('shouldReconnect', () => {
  it('reconnects after an ordinary disconnect', () => {
    expect(shouldReconnect('disconnected')).toBe(true);
  });

  it.each(['banned', 'linked', 'connecting'] as const)('does not reconnect for %s', (state) => {
    expect(shouldReconnect(state)).toBe(false);
  });
});

describe('classifyDisconnect', () => {
  it('stops for a 401/banned that arrives AFTER the device actually linked (real logout)', () => {
    expect(classifyDisconnect('banned', true)).toBe('stop-logged-out');
  });

  it('reconnects and RESUMES for an ordinary blip on a linked session', () => {
    expect(classifyDisconnect('disconnected', true)).toBe('reconnect-resume');
  });

  it('reconnects FRESH for a banned/401 that arrives before the device ever linked', () => {
    // The core bug: a pairing/QR code expiring unused yields a pre-link
    // 401 that must NOT be treated as a real ban - reconnect from clean
    // creds, not the half-registered ones that cause a doomed passive login.
    expect(classifyDisconnect('banned', false)).toBe('reconnect-fresh');
  });

  it('reconnects FRESH for a pre-link disconnect (code expired, never linked)', () => {
    expect(classifyDisconnect('disconnected', false)).toBe('reconnect-fresh');
  });

  it('RESUMES on a post-pairing restartRequired (515) even when wasLinked still reads false', () => {
    // The pairing-success bug: Baileys closes with 515 the instant a link
    // succeeds, before any 'open' event and before its buffered creds.update
    // flips creds.registered - so wasLinked is false here. Without the
    // restartRequired override this fell through to 'reconnect-fresh', which
    // wiped the just-paired creds and left WhatsApp showing "couldn't link
    // device". It must resume, not start fresh.
    expect(classifyDisconnect('disconnected', false, true)).toBe('reconnect-resume');
  });
});

describe('reportedConnectionState', () => {
  it('downgrades a pre-link 401 (banned, never linked) to disconnected', () => {
    // The false-ban bug: a number only ever mid-linking hits a pre-link
    // 401 that Baileys reports as 'banned'. It must be reported to the app
    // as 'disconnected', not "Banned / WhatsApp unlinked this device".
    expect(reportedConnectionState('banned', false)).toBe('disconnected');
  });

  it('keeps a genuine post-link 401 (banned after the device linked) as banned', () => {
    expect(reportedConnectionState('banned', true)).toBe('banned');
  });

  it('passes ordinary states through unchanged regardless of wasLinked', () => {
    expect(reportedConnectionState('disconnected', false)).toBe('disconnected');
    expect(reportedConnectionState('linked', false)).toBe('linked');
    expect(reportedConnectionState('connecting', true)).toBe('connecting');
  });
});

describe('computeBackoffMs', () => {
  it('grows exponentially with attempt (using the high end of the jitter range)', () => {
    // random()=1 gives the top of the full-jitter window: exp/2 + exp/2 = exp.
    expect(computeBackoffMs(0, () => 1, 3000, 60_000)).toBe(3000);
    expect(computeBackoffMs(1, () => 1, 3000, 60_000)).toBe(6000);
    expect(computeBackoffMs(2, () => 1, 3000, 60_000)).toBe(12_000);
  });

  it('caps the delay so it never runs away', () => {
    expect(computeBackoffMs(20, () => 1, 3000, 60_000)).toBe(60_000);
  });

  it('applies jitter: random()=0 gives half the exponential, spreading retries', () => {
    expect(computeBackoffMs(1, () => 0, 3000, 60_000)).toBe(3000);
  });

  it('has a sane, bounded max-attempt cap', () => {
    expect(MAX_RECONNECT_ATTEMPTS).toBeGreaterThan(0);
    expect(MAX_RECONNECT_ATTEMPTS).toBeLessThanOrEqual(20);
  });
});

describe('makeOutboundDispatchHandler', () => {
  function setup() {
    const calls: string[] = [];
    const sendResults: SendResultEnvelope[] = [];
    const handle = makeOutboundDispatchHandler(
      async (tenantId, conversationId) => {
        calls.push(`typing:${tenantId}:${conversationId}`);
      },
      async (message: OutboundMessage) => {
        calls.push(`send:${message.conversationId}:${message.kind}:${message.text}:${message.mediaS3Key ?? ''}`);
        return { waMessageId: 'wa1' };
      },
      async (tenantId, conversationId, waMessageId, newText) => {
        calls.push(`edit:${tenantId}:${conversationId}:${waMessageId}:${newText}`);
      },
      async (tenantId, conversationId, waMessageId) => {
        calls.push(`delete:${tenantId}:${conversationId}:${waMessageId}`);
      },
      async (result) => {
        sendResults.push(result);
      },
      { sleep: async () => {}, random: () => 0 },
    );
    return { calls, sendResults, handle };
  }

  it('sends typing then the message for a send envelope, and publishes the send result', async () => {
    const { calls, sendResults, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'send',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      kind: 'text',
      text: 'bonjour',
    };
    await handle(envelope);
    expect(calls).toEqual(['typing:t1:c1', 'send:c1:text:bonjour:']);
    expect(sendResults).toEqual([{ tenant_id: 't1', message_id: 'm1', wa_message_id: 'wa1' }]);
  });

  it('carries kind and media_s3_key through for an image send envelope', async () => {
    const { calls, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'send',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      kind: 'image',
      text: 'voici la photo',
      media_s3_key: 'tenants/t1/outbound/img1',
    };
    await handle(envelope);
    expect(calls).toEqual(['typing:t1:c1', 'send:c1:image:voici la photo:tenants/t1/outbound/img1']);
  });

  it('calls editMessage for an edit envelope without dispatch pacing', async () => {
    const { calls, sendResults, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'edit',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      wa_message_id: 'wa1',
      text: 'corrected',
    };
    await handle(envelope);
    expect(calls).toEqual(['edit:t1:c1:wa1:corrected']);
    expect(sendResults).toEqual([]);
  });

  it('calls deleteMessage for a delete envelope without dispatch pacing', async () => {
    const { calls, sendResults, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'delete',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      wa_message_id: 'wa1',
    };
    await handle(envelope);
    expect(calls).toEqual(['delete:t1:c1:wa1']);
    expect(sendResults).toEqual([]);
  });
});
