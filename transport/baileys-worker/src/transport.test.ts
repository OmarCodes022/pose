import { describe, expect, it } from 'vitest';
import type { ConnectionEvent, InboundMessage, OutboundMessage, QrCodeEvent, Transport } from './transport.js';

class InMemoryTransport implements Transport {
  sent: OutboundMessage[] = [];
  private inboundHandler?: (message: InboundMessage) => Promise<void>;
  private connectionHandler?: (event: ConnectionEvent) => Promise<void>;
  private qrHandler?: (event: QrCodeEvent) => Promise<void>;

  async sendMessage(message: OutboundMessage) {
    this.sent.push(message);
    return { waMessageId: `fake-${this.sent.length}` };
  }
  async sendTyping() {}
  async editMessage() {}
  async deleteMessage() {}
  onInboundMessage(handler: (message: InboundMessage) => Promise<void>) {
    this.inboundHandler = handler;
  }
  onConnectionEvent(handler: (event: ConnectionEvent) => Promise<void>) {
    this.connectionHandler = handler;
  }
  onQrCode(handler: (event: QrCodeEvent) => Promise<void>) {
    this.qrHandler = handler;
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
});
