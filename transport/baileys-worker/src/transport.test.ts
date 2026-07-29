import { describe, expect, it } from 'vitest';
import type {
  ConnectionEvent,
  ConversationReadEvent,
  ForwardContent,
  InboundMessage,
  MessageStatusUpdate,
  MissedCallEvent,
  OutboundMessage,
  QrCodeEvent,
  Transport,
} from './transport.js';

class InMemoryTransport implements Transport {
  sent: OutboundMessage[] = [];
  reactions: { waMessageId: string; emoji: string; targetFromMe: boolean }[] = [];
  forwards: { toPhoneNumber: string; content: ForwardContent }[] = [];
  reads: { conversationId: string; waMessageIds: string[] }[] = [];
  private inboundHandler?: (message: InboundMessage) => Promise<void>;
  private connectionHandler?: (event: ConnectionEvent) => Promise<void>;
  private qrHandler?: (event: QrCodeEvent) => Promise<void>;
  private statusHandler?: (update: MessageStatusUpdate) => Promise<void>;
  private missedCallHandler?: (event: MissedCallEvent) => Promise<void>;
  private conversationReadHandler?: (event: ConversationReadEvent) => Promise<void>;

  async sendMessage(message: OutboundMessage) {
    this.sent.push(message);
    return { waMessageId: `fake-${this.sent.length}` };
  }
  async sendTyping() {}
  async editMessage() {}
  async deleteMessage() {}
  async reactToMessage(_t: string, _c: string, waMessageId: string, emoji: string, targetFromMe: boolean) {
    this.reactions.push({ waMessageId, emoji, targetFromMe });
    return { waMessageId: `react-${this.reactions.length}` };
  }
  async forwardMessage(toPhoneNumber: string, content: ForwardContent) {
    this.forwards.push({ toPhoneNumber, content });
    return { waMessageId: `fwd-${this.forwards.length}` };
  }
  async markMessagesRead(_t: string, conversationId: string, waMessageIds: string[]) {
    this.reads.push({ conversationId, waMessageIds });
  }
  onInboundMessage(handler: (message: InboundMessage) => Promise<void>) {
    this.inboundHandler = handler;
  }
  onConnectionEvent(handler: (event: ConnectionEvent) => Promise<void>) {
    this.connectionHandler = handler;
  }
  onQrCode(handler: (event: QrCodeEvent) => Promise<void>) {
    this.qrHandler = handler;
  }
  onMessageStatusUpdate(handler: (update: MessageStatusUpdate) => Promise<void>) {
    this.statusHandler = handler;
  }
  onMissedCall(handler: (event: MissedCallEvent) => Promise<void>) {
    this.missedCallHandler = handler;
  }
  onConversationReadOnPhone(handler: (event: ConversationReadEvent) => Promise<void>) {
    this.conversationReadHandler = handler;
  }
  async requestPairingCode() {
    return 'FAKE0000';
  }
  async simulateInbound(message: InboundMessage) {
    await this.inboundHandler?.(message);
  }
  async simulateConnectionEvent(event: ConnectionEvent) {
    await this.connectionHandler?.(event);
  }
  async simulateStatusUpdate(update: MessageStatusUpdate) {
    await this.statusHandler?.(update);
  }
  async simulateMissedCall(event: MissedCallEvent) {
    await this.missedCallHandler?.(event);
  }
  async simulateConversationReadOnPhone(event: ConversationReadEvent) {
    await this.conversationReadHandler?.(event);
  }
}

describe('Transport interface', () => {
  it('a conforming implementation can send and report the resulting message id', async () => {
    const transport = new InMemoryTransport();
    const result = await transport.sendMessage({
      tenantId: 't1',
      conversationId: 'c1',
      kind: 'text',
      text: 'salut',
    });
    expect(result.waMessageId).toBe('fake-1');
    expect(transport.sent).toHaveLength(1);
  });

  it('routes inbound messages to the registered handler', async () => {
    const transport = new InMemoryTransport();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (message) => {
      received.push(message);
    });
    await transport.simulateInbound({
      tenantId: 't1',
      waMessageId: 'wa1',
      fromPhoneNumber: '+33600000000',
      kind: 'text',
      text: 'dispo demain 15h?',
      sentAt: new Date().toISOString(),
    });
    expect(received).toHaveLength(1);
  });

  it('records reactions and forwards and reports their own message ids', async () => {
    const transport = new InMemoryTransport();
    const react = await transport.reactToMessage('t1', 'c1', 'wa1', '❤️', false);
    const fwd = await transport.forwardMessage('+33600000009', { kind: 'text', text: 'hi' });
    expect(react.waMessageId).toBe('react-1');
    expect(fwd.waMessageId).toBe('fwd-1');
    expect(transport.reactions).toEqual([{ waMessageId: 'wa1', emoji: '❤️', targetFromMe: false }]);
    expect(transport.forwards).toEqual([{ toPhoneNumber: '+33600000009', content: { kind: 'text', text: 'hi' } }]);
  });

  it('records read receipts against the conversation', async () => {
    const transport = new InMemoryTransport();
    await transport.markMessagesRead('t1', 'c1', ['wa-in-1', 'wa-in-2']);
    expect(transport.reads).toEqual([{ conversationId: 'c1', waMessageIds: ['wa-in-1', 'wa-in-2'] }]);
  });

  it('routes a read-on-phone event to the registered handler', async () => {
    const transport = new InMemoryTransport();
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });
    await transport.simulateConversationReadOnPhone({ tenantId: 't1', conversationId: 'c1' });
    expect(reads).toEqual([{ tenantId: 't1', conversationId: 'c1' }]);
  });

  it('routes delivery-status updates and missed calls to their handlers', async () => {
    const transport = new InMemoryTransport();
    const statuses: MessageStatusUpdate[] = [];
    const calls: MissedCallEvent[] = [];
    transport.onMessageStatusUpdate(async (u) => {
      statuses.push(u);
    });
    transport.onMissedCall(async (e) => {
      calls.push(e);
    });
    await transport.simulateStatusUpdate({ tenantId: 't1', waMessageId: 'wa1', status: 'delivered' });
    await transport.simulateMissedCall({ tenantId: 't1', fromPhoneNumber: '+33600000000', callId: 'call1', at: 'now' });
    expect(statuses).toEqual([{ tenantId: 't1', waMessageId: 'wa1', status: 'delivered' }]);
    expect(calls).toEqual([{ tenantId: 't1', fromPhoneNumber: '+33600000000', callId: 'call1', at: 'now' }]);
  });
});
