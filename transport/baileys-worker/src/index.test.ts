import { describe, expect, it } from 'vitest';
import {
  classifyDisconnect,
  computeBackoffMs,
  fetchOwnTaskArn,
  makeConnectionStatusHandler,
  makeInboundForwarder,
  makeMessageStatusHandler,
  makeMissedCallHandler,
  makeOutboundDispatchHandler,
  makePairingCodeHandler,
  makeQrCodeHandler,
  makeReadSyncForwarder,
  MAX_RECONNECT_ATTEMPTS,
  shouldGiveUp,
  shouldReconnect,
} from './index.js';
import type { InboundEnvelope, MessageStatusEnvelope, NotifEventEnvelope, OutboundEnvelope, ReadSyncEnvelope, SendResultEnvelope } from './queue.js';
import type { SessionStatus } from './session-store.js';
import type { ConversationReadEvent, ForwardContent, InboundMessage, MessageStatusUpdate, MissedCallEvent, OutboundMessage, QrCodeEvent } from './transport.js';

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

  it('carries a voice-note duration and a document file name through for the Inbox preview (issue #10)', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-audio',
      fromPhoneNumber: '+33600000001',
      kind: 'audio',
      mediaS3Key: 'tenants/t1/inbound/wa-audio',
      mediaDurationSec: 7,
      sentAt: '2026-01-01T00:00:00Z',
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-doc',
      fromPhoneNumber: '+33600000001',
      kind: 'document',
      mediaS3Key: 'tenants/t1/inbound/wa-doc',
      mediaFilename: 'devis.pdf',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.media_duration_sec).toBe(7);
    expect(published[1]?.media_filename).toBe('devis.pdf');
  });

  it('forwards the captured contact identity (push name, saved name, photo url)', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-id',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'coucou',
      pushName: 'Jamal',
      contactName: 'Maman',
      photoUrl: 'https://pps.whatsapp.net/jamal.jpg',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]).toMatchObject({
      push_name: 'Jamal',
      contact_name: 'Maman',
      photo_url: 'https://pps.whatsapp.net/jamal.jpg',
    });
  });

  it('forwards a customer reaction as kind=reaction with the emoji and the reaction/target ids', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-target',
      reactionWaMessageId: 'wa-reaction',
      fromPhoneNumber: '+33600000001',
      kind: 'reaction',
      text: '❤️',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published).toEqual([
      {
        tenant_id: 't1',
        from_phone_number: '+33600000001',
        wa_message_id: 'wa-target',
        kind: 'reaction',
        content: '❤️',
        media_s3_key: undefined,
        reaction_wa_message_id: 'wa-reaction',
        sent_at: '2026-01-01T00:00:00Z',
      },
    ]);
  });

  it('forwards a reaction removal as an empty-string content', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-target',
      reactionWaMessageId: 'wa-reaction',
      fromPhoneNumber: '+33600000001',
      kind: 'reaction',
      text: '',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.kind).toBe('reaction');
    expect(published[0]?.content).toBe('');
  });

  it('carries the quoted wa id through onto the envelope for a customer reply', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-reply',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'oui',
      quotedWaMessageId: 'wa-quoted-target',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.quoted_wa_message_id).toBe('wa-quoted-target');
  });

  it('leaves quoted_wa_message_id unset for a non-reply message', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'salut',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.quoted_wa_message_id).toBeUndefined();
  });

  it('flags an owner-sent (fromMe) message with from_me=true on the envelope', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa-owner',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'je vous rappelle',
      sentAt: '2026-01-01T00:00:00Z',
      fromMe: true,
    });
    expect(published[0]?.from_me).toBe(true);
  });

  it('leaves from_me unset for an ordinary customer message', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'text',
      text: 'salut',
      sentAt: '2026-01-01T00:00:00Z',
      fromMe: false,
    });
    expect(published[0]?.from_me).toBeUndefined();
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

describe('fetchOwnTaskArn', () => {
  const silent = { warn: () => {} };

  it('resolves the TaskARN from the ECS task metadata endpoint', async () => {
    const fetched: string[] = [];
    const fakeFetch = (async (url: string) => {
      fetched.push(url);
      return { json: async () => ({ TaskARN: 'arn:aws:ecs:eu-west-1:1:task/c/abc' }) };
    }) as unknown as typeof fetch;
    await expect(fetchOwnTaskArn(silent, fakeFetch, 'http://169.254.170.2/v4/x')).resolves.toBe('arn:aws:ecs:eu-west-1:1:task/c/abc');
    expect(fetched).toEqual(['http://169.254.170.2/v4/x/task']);
  });

  it('returns undefined (unfenced) when the metadata fetch fails, rather than crashing the worker', async () => {
    const warned: string[] = [];
    const log = { warn: (msg: string) => warned.push(msg) };
    const fakeFetch = (async () => {
      throw new Error('metadata unreachable');
    }) as unknown as typeof fetch;
    await expect(fetchOwnTaskArn(log, fakeFetch, 'http://169.254.170.2/v4/x')).resolves.toBeUndefined();
    expect(warned).toHaveLength(1);
  });

  it('returns undefined outside ECS with no override env', async () => {
    delete process.env.WORKER_TASK_ARN;
    await expect(fetchOwnTaskArn(silent, undefined as never, undefined)).resolves.toBeUndefined();
  });

  it('honours the WORKER_TASK_ARN override outside ECS', async () => {
    process.env.WORKER_TASK_ARN = 'arn:override';
    try {
      await expect(fetchOwnTaskArn(silent, undefined as never, undefined)).resolves.toBe('arn:override');
    } finally {
      delete process.env.WORKER_TASK_ARN;
    }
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

describe('shouldGiveUp', () => {
  it('never gives up on a registered (linked) session, however many attempts', () => {
    expect(shouldGiveUp(true, 0)).toBe(false);
    expect(shouldGiveUp(true, MAX_RECONNECT_ATTEMPTS)).toBe(false);
    expect(shouldGiveUp(true, MAX_RECONNECT_ATTEMPTS * 100)).toBe(false);
  });

  it('caps a never-linked session at MAX_RECONNECT_ATTEMPTS', () => {
    expect(shouldGiveUp(false, MAX_RECONNECT_ATTEMPTS - 1)).toBe(false);
    expect(shouldGiveUp(false, MAX_RECONNECT_ATTEMPTS)).toBe(true);
  });
});

describe('makeOutboundDispatchHandler', () => {
  function setup() {
    const calls: string[] = [];
    const sendResults: SendResultEnvelope[] = [];
    const sentMessages: OutboundMessage[] = [];
    const reactions: { tenantId: string; conversationId: string; waMessageId: string; emoji: string; targetFromMe: boolean }[] = [];
    const forwards: { toPhoneNumber: string; content: ForwardContent }[] = [];
    const reads: { tenantId: string; conversationId: string; waMessageIds: string[] }[] = [];
    const handle = makeOutboundDispatchHandler(
      async (tenantId, conversationId) => {
        calls.push(`typing:${tenantId}:${conversationId}`);
      },
      async (message: OutboundMessage) => {
        calls.push(`send:${message.conversationId}:${message.kind}:${message.text}:${message.mediaS3Key ?? ''}`);
        sentMessages.push(message);
        return { waMessageId: 'wa1' };
      },
      async (tenantId, conversationId, waMessageId, newText) => {
        calls.push(`edit:${tenantId}:${conversationId}:${waMessageId}:${newText}`);
      },
      async (tenantId, conversationId, waMessageId) => {
        calls.push(`delete:${tenantId}:${conversationId}:${waMessageId}`);
      },
      async (tenantId, conversationId, waMessageId, emoji, targetFromMe) => {
        calls.push(`react:${conversationId}:${waMessageId}:${emoji}:${targetFromMe}`);
        reactions.push({ tenantId, conversationId, waMessageId, emoji, targetFromMe });
        return { waMessageId: 'reaction-wa1' };
      },
      async (toPhoneNumber, content) => {
        calls.push(`forward:${toPhoneNumber}:${content.kind}:${content.text ?? ''}`);
        forwards.push({ toPhoneNumber, content });
        return { waMessageId: 'forward-wa1' };
      },
      async (tenantId, conversationId, waMessageIds) => {
        calls.push(`read:${conversationId}:${waMessageIds.join(',')}`);
        reads.push({ tenantId, conversationId, waMessageIds });
      },
      async (result) => {
        sendResults.push(result);
      },
      { sleep: async () => {}, random: () => 0 },
    );
    return { calls, sendResults, sentMessages, reactions, forwards, reads, handle };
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

  it('reacts for a react envelope, without pacing and without a send-result', async () => {
    const { calls, sendResults, reactions, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'react',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      wa_message_id: 'wa-target',
      emoji: '❤️',
      target_from_me: true,
    };
    await handle(envelope);
    expect(calls).toEqual(['react:c1:wa-target:❤️:true']);
    expect(reactions).toEqual([{ tenantId: 't1', conversationId: 'c1', waMessageId: 'wa-target', emoji: '❤️', targetFromMe: true }]);
    // Never a send-result: message_id is the target, not a new message row.
    expect(sendResults).toEqual([]);
  });

  it('defaults target_from_me to false when the react envelope omits it (removal with empty emoji)', async () => {
    const { reactions, handle } = setup();
    await handle({ action: 'react', tenant_id: 't1', conversation_id: 'c1', message_id: 'm1', wa_message_id: 'wa-target', emoji: '' });
    expect(reactions).toEqual([{ tenantId: 't1', conversationId: 'c1', waMessageId: 'wa-target', emoji: '', targetFromMe: false }]);
  });

  it('forwards source content to the destination number, without a send-result', async () => {
    const { calls, sendResults, forwards, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'forward',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      wa_message_id: 'wa-src',
      to_phone_number: '+33600000009',
      kind: 'text',
      text: 'à transférer',
    };
    await handle(envelope);
    expect(calls).toEqual(['forward:+33600000009:text:à transférer']);
    expect(forwards).toEqual([{ toPhoneNumber: '+33600000009', content: { kind: 'text', text: 'à transférer', mediaS3Key: undefined, latitude: undefined, longitude: undefined } }]);
    expect(sendResults).toEqual([]);
  });

  it('marks messages read for a read envelope, without pacing and without a send-result', async () => {
    const { calls, sendResults, reads, handle } = setup();
    const envelope: OutboundEnvelope = {
      action: 'read',
      tenant_id: 't1',
      conversation_id: 'c1',
      wa_message_ids: ['wa-in-1', 'wa-in-2'],
    };
    await handle(envelope);
    expect(calls).toEqual(['read:c1:wa-in-1,wa-in-2']);
    expect(reads).toEqual([{ tenantId: 't1', conversationId: 'c1', waMessageIds: ['wa-in-1', 'wa-in-2'] }]);
    // No send-result: a read receipt has no messages row of our own.
    expect(sendResults).toEqual([]);
  });

  it('threads a reply: passes quoted_wa_message_id and quoted_from_me through to the send', async () => {
    const { sentMessages, sendResults, handle } = setup();
    await handle({
      action: 'send',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      kind: 'text',
      text: 'oui bien sûr',
      quoted_wa_message_id: 'wa-quoted',
      quoted_from_me: false,
    });
    expect(sentMessages[0]).toMatchObject({ quotedWaMessageId: 'wa-quoted', quotedFromMe: false });
    expect(sendResults).toEqual([{ tenant_id: 't1', message_id: 'm1', wa_message_id: 'wa1' }]);
  });

  it('carries location coordinates through for a location send envelope', async () => {
    const { sentMessages, handle } = setup();
    await handle({
      action: 'send',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      kind: 'location',
      text: '',
      latitude: 48.8566,
      longitude: 2.3522,
    });
    expect(sentMessages[0]).toMatchObject({ kind: 'location', latitude: 48.8566, longitude: 2.3522 });
  });
});

describe('makeMessageStatusHandler', () => {
  it('publishes a MessageStatusEnvelope keyed by wa_message_id for the tenant', async () => {
    const published: MessageStatusEnvelope[] = [];
    const handle = makeMessageStatusHandler(async (status) => {
      published.push(status);
    }, 't1');
    const update: MessageStatusUpdate = { tenantId: 't1', waMessageId: 'wa1', status: 'read' };
    await handle(update);
    expect(published).toEqual([{ tenant_id: 't1', wa_message_id: 'wa1', status: 'read' }]);
  });
});

describe('makeMissedCallHandler', () => {
  it('publishes a kind=system missed_call inbound envelope keyed by the call id', async () => {
    const published: InboundEnvelope[] = [];
    const handle = makeMissedCallHandler(async (message) => {
      published.push(message);
    }, 't1');
    const event: MissedCallEvent = { tenantId: 't1', fromPhoneNumber: '+33600000000', callId: 'call-1', at: '2026-01-01T00:00:00Z' };
    await handle(event);
    expect(published).toEqual([
      { tenant_id: 't1', from_phone_number: '+33600000000', wa_message_id: 'call-1', kind: 'system', content: 'missed_call', sent_at: '2026-01-01T00:00:00Z' },
    ]);
  });
});

describe('makeReadSyncForwarder', () => {
  it('publishes a type=read_sync envelope carrying the resolved conversation id', async () => {
    const published: ReadSyncEnvelope[] = [];
    const handle = makeReadSyncForwarder(async (envelope) => {
      published.push(envelope);
    }, 't1');
    const event: ConversationReadEvent = { tenantId: 't1', conversationId: 'conv-42' };
    await handle(event);
    expect(published).toEqual([{ type: 'read_sync', tenant_id: 't1', conversation_id: 'conv-42' }]);
  });
});
