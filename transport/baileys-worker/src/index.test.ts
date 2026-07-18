import { describe, expect, it } from 'vitest';
import { makeConnectionStatusHandler, makeInboundForwarder, makeOutboundDispatchHandler } from './index.js';
import type { InboundEnvelope, OutboundEnvelope } from './queue.js';
import type { SessionStatus } from './session-store.js';
import type { InboundMessage, OutboundMessage } from './transport.js';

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
      { tenantId: 't1', fromPhoneNumber: '+33600000001', waMessageId: 'wa1', content: 'salut', sentAt: '2026-01-01T00:00:00Z' },
    ]);
  });

  it('defaults content to an empty string for non-text messages', async () => {
    const published: InboundEnvelope[] = [];
    const forward = makeInboundForwarder(async (message) => {
      published.push(message);
    });
    await forward({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000001',
      kind: 'image',
      sentAt: '2026-01-01T00:00:00Z',
    });
    expect(published[0]?.content).toBe('');
  });
});

describe('makeConnectionStatusHandler', () => {
  it('maps the connection event state onto session status for the given tenant', async () => {
    const updates: [string, SessionStatus][] = [];
    const handle = makeConnectionStatusHandler(async (tenantId, status) => {
      updates.push([tenantId, status]);
    }, 't1');
    await handle({ tenantId: 't1', state: 'linked', at: '2026-01-01T00:00:00Z' });
    expect(updates).toEqual([['t1', 'linked']]);
  });
});

describe('makeOutboundDispatchHandler', () => {
  it('sends typing then the message for the envelope conversation', async () => {
    const calls: string[] = [];
    const handle = makeOutboundDispatchHandler(
      async (tenantId, conversationId) => {
        calls.push(`typing:${tenantId}:${conversationId}`);
      },
      async (message: OutboundMessage) => {
        calls.push(`send:${message.conversationId}:${message.text}`);
        return { waMessageId: 'wa1' };
      },
      { sleep: async () => {}, random: () => 0 },
    );
    const envelope: OutboundEnvelope = { tenantId: 't1', conversationId: 'c1', text: 'bonjour' };
    await handle(envelope);
    expect(calls).toEqual(['typing:t1:c1', 'send:c1:bonjour']);
  });
});
