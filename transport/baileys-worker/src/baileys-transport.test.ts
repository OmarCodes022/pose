import { describe, expect, it } from 'vitest';
import {
  BaileysTransport,
  type BaileysAuthState,
  type BaileysSendContent,
  type BaileysSendOptions,
  type BaileysSocketLike,
  type DownloadMedia,
} from './baileys-transport.js';
import type { ConversationDirectory } from './directory.js';
import type { MediaStore } from './media-store.js';
import type {
  ConnectionEvent,
  ConversationReadEvent,
  InboundMessage,
  MessageStatusUpdate,
  MissedCallEvent,
  QrCodeEvent,
} from './transport.js';

class FakeMediaStore implements MediaStore {
  uploaded: { key: string; bytes: Buffer; contentType: string }[] = [];
  downloadResponses = new Map<string, Buffer>();

  async upload(key: string, bytes: Buffer, contentType: string): Promise<void> {
    this.uploaded.push({ key, bytes, contentType });
  }

  async download(key: string): Promise<Buffer> {
    const bytes = this.downloadResponses.get(key);
    if (!bytes) throw new Error(`no fake download response for ${key}`);
    return bytes;
  }
}

class FakeBaileysSocket implements BaileysSocketLike {
  sentMessages: { jid: string; content: BaileysSendContent; options?: BaileysSendOptions }[] = [];
  presenceUpdates: { type: string; jid?: string }[] = [];
  pairingCodeRequests: string[] = [];
  pairingCodeResponse = 'ABCD1234';
  private handlers: Record<string, ((arg?: unknown) => void)[]> = {};

  async sendMessage(jid: string, content: BaileysSendContent, options?: BaileysSendOptions) {
    // Only record `options` when present so existing exact-match assertions
    // (which expect just { jid, content }) stay green.
    this.sentMessages.push(options ? { jid, content, options } : { jid, content });
    return { key: { id: `wa-${this.sentMessages.length}` } };
  }

  async sendPresenceUpdate(type: 'composing' | 'paused', jid?: string) {
    this.presenceUpdates.push({ type, jid });
  }

  readReceipts: { remoteJid: string; id: string; participant: string | undefined }[][] = [];
  async readMessages(keys: { remoteJid: string; id: string; participant: string | undefined }[]) {
    this.readReceipts.push(keys);
  }

  async requestPairingCode(phoneNumber: string): Promise<string> {
    this.pairingCodeRequests.push(phoneNumber);
    return this.pairingCodeResponse;
  }

  // Profile-photo lookups for the contact avatar. A jid in `photoThrows` throws
  // (Baileys' no-photo/hidden case); otherwise the mapped url (or undefined) is
  // returned. `photoCalls` records every jid asked, so a test can assert the
  // owner's own (fromMe) messages never trigger a lookup.
  photoResponses = new Map<string, string>();
  photoThrows = new Set<string>();
  photoCalls: string[] = [];
  async profilePictureUrl(jid: string): Promise<string | undefined> {
    this.photoCalls.push(jid);
    if (this.photoThrows.has(jid)) throw new Error('item-not-found (404)');
    return this.photoResponses.get(jid);
  }

  ev = {
    on: (event: string, handler: (arg?: unknown) => void) => {
      (this.handlers[event] ??= []).push(handler);
    },
  } as BaileysSocketLike['ev'];

  emit(event: string, arg?: unknown) {
    for (const handler of this.handlers[event] ?? []) handler(arg);
  }
}

class FakeDirectory implements ConversationDirectory {
  // The conversation the reverse (phone -> conversation) lookup resolves to.
  // Default a known id so read-sync tests resolve; set to null to simulate a
  // chat posé does not know. lookedUpPhoneNumbers records what the transport
  // asked about, so a test can assert the jid was mapped to the right number.
  conversationId: string | null = 'conv-known';
  lookedUpPhoneNumbers: string[] = [];
  constructor(private readonly phoneNumber: string) {}
  async getCustomerPhoneNumber(): Promise<string> {
    return this.phoneNumber;
  }
  async getConversationIdForPhoneNumber(_tenantId: string, phoneNumber: string): Promise<string | null> {
    this.lookedUpPhoneNumbers.push(phoneNumber);
    return this.conversationId;
  }
}

function setup(phoneNumber = '+33600000001', downloadMedia: DownloadMedia = async () => null) {
  const socket = new FakeBaileysSocket();
  const directory = new FakeDirectory(phoneNumber);
  const mediaStore = new FakeMediaStore();
  const authUpdates: BaileysAuthState[] = [];
  const errors: { context: string; error: unknown }[] = [];
  const logs: { msg: string; fields?: Record<string, unknown> }[] = [];
  const authState = { creds: {}, keys: {} } as BaileysAuthState;
  const transport = new BaileysTransport(
    'tenant-1',
    authState,
    () => socket,
    directory,
    mediaStore,
    downloadMedia,
    async (state) => {
      authUpdates.push(state);
    },
    (context, error) => errors.push({ context, error }),
    { info: (msg, fields) => logs.push({ msg, fields }) },
  );
  return { socket, directory, mediaStore, transport, authUpdates, authState, errors, logs };
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('BaileysTransport.sendMessage', () => {
  it('resolves the phone number into a jid and sends a text message', async () => {
    const { socket, transport } = setup();
    const result = await transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'text', text: 'salut' });
    expect(socket.sentMessages).toEqual([{ jid: '33600000001@s.whatsapp.net', content: { text: 'salut' } }]);
    expect(result.waMessageId).toBe('wa-1');
  });

  it('throws when a text message is missing text', async () => {
    const { transport } = setup();
    await expect(transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'text' })).rejects.toThrow();
  });

  it('downloads the image from the media store and sends it with a caption', async () => {
    const { socket, mediaStore, transport } = setup();
    const bytes = Buffer.from('fake-image-bytes');
    mediaStore.downloadResponses.set('tenants/tenant-1/outbound/img1', bytes);

    const result = await transport.sendMessage({
      tenantId: 'tenant-1',
      conversationId: 'c1',
      kind: 'image',
      text: 'voici la photo',
      mediaS3Key: 'tenants/tenant-1/outbound/img1',
    });

    expect(socket.sentMessages).toEqual([{ jid: '33600000001@s.whatsapp.net', content: { image: bytes, caption: 'voici la photo' } }]);
    expect(result.waMessageId).toBe('wa-1');
  });

  it('throws when an image message is missing mediaS3Key', async () => {
    const { transport } = setup();
    await expect(transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'image' })).rejects.toThrow();
  });

  it('throws for an audio or document message this pass', async () => {
    const { transport } = setup();
    await expect(
      transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'audio', mediaS3Key: 'k1' }),
    ).rejects.toThrow();
  });
});

describe('BaileysTransport.sendTyping', () => {
  it('sends a composing presence update to the resolved jid', async () => {
    const { socket, transport } = setup();
    await transport.sendTyping('tenant-1', 'c1');
    expect(socket.presenceUpdates).toEqual([{ type: 'composing', jid: '33600000001@s.whatsapp.net' }]);
  });
});

describe('BaileysTransport inbound messages', () => {
  it('translates an inbound customer text message and flags it not-fromMe', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          message: { conversation: 'dispo demain?' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ fromPhoneNumber: '+33600000002', kind: 'text', text: 'dispo demain?', fromMe: false });
  });

  it('captures the customer push name and profile photo on an inbound text message', async () => {
    const { socket, transport } = setup();
    socket.photoResponses.set('33600000002@s.whatsapp.net', 'https://pps.whatsapp.net/jamal.jpg');
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          pushName: 'Jamal',
          message: { conversation: 'dispo demain?' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ pushName: 'Jamal', photoUrl: 'https://pps.whatsapp.net/jamal.jpg' });
  });

  it("captures the owner's saved contact name from WhatsApp contact sync", async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    // The owner has this number saved as "Maman"; the contact also carries its
    // own push name. Contact.name (saved) is what we key, not Contact.notify.
    socket.emit('contacts.upsert', [{ id: '33600000002@s.whatsapp.net', name: 'Maman', notify: 'Jamal' }]);
    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          pushName: 'Jamal',
          message: { conversation: 'coucou' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ contactName: 'Maman', pushName: 'Jamal' });
  });

  it('captures saved contact names from the initial history sync (messaging-history.set)', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messaging-history.set', { contacts: [{ id: '33600000002@s.whatsapp.net', name: 'Papa' }] });
    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          message: { conversation: 'bonjour' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ contactName: 'Papa' });
  });

  it('treats a missing/hidden profile photo as no photo without surfacing an error', async () => {
    const { socket, transport, errors } = setup();
    socket.photoThrows.add('33600000002@s.whatsapp.net');
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          pushName: 'Jamal',
          message: { conversation: 'salut' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0].photoUrl).toBeUndefined();
    expect(received[0].pushName).toBe('Jamal');
    expect(errors).toHaveLength(0);
  });

  it('does not capture identity or look up a photo for an owner-sent (fromMe) message', async () => {
    const { socket, transport } = setup();
    socket.photoResponses.set('33600000002@s.whatsapp.net', 'https://pps.whatsapp.net/owner.jpg');
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-owner', fromMe: true },
          pushName: 'The Owner',
          message: { conversation: 'je vous rappelle' },
          messageTimestamp: 1700000001,
        },
      ],
    });
    await flushMicrotasks();

    // pushName on a fromMe message is the OWNER's, so none of the customer
    // identity is captured, and the photo lookup is skipped entirely.
    expect(received[0].pushName).toBeUndefined();
    expect(received[0].contactName).toBeUndefined();
    expect(received[0].photoUrl).toBeUndefined();
    expect(socket.photoCalls).not.toContain('33600000002@s.whatsapp.net');
  });

  it('forwards an owner-sent (fromMe) text message flagged fromMe, keyed by the recipient number', async () => {
    // The owner replied to a customer from their own WhatsApp app. remoteJid
    // is the RECIPIENT (the customer), so it resolves to the conversation the
    // owner is talking in. fromMe=true tells agent_runner to store it as
    // author='provider' and skip the AI (and dedupe posé's own echoes).
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-owner', fromMe: true },
          message: { conversation: 'je vous rappelle demain' },
          messageTimestamp: 1700000001,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      fromPhoneNumber: '+33600000002',
      kind: 'text',
      text: 'je vous rappelle demain',
      waMessageId: 'wa-owner',
      fromMe: true,
    });
  });

  it('forwards an owner-sent (fromMe) media message flagged fromMe', async () => {
    const downloadMedia: DownloadMedia = async () => ({ bytes: Buffer.from('owner-bytes'), contentType: 'image/jpeg' });
    const { socket, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-owner-img', fromMe: true },
          message: { imageMessage: { mimetype: 'image/jpeg', caption: 'voici' } },
          messageTimestamp: 1700000002,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      kind: 'image',
      text: 'voici',
      mediaS3Key: 'tenants/tenant-1/inbound/wa-owner-img',
      fromMe: true,
    });
  });

  it('resolves a @lid sender to its real phone number via remoteJidAlt', async () => {
    // Production bug (tenant 1c33c587-98f2-4c91-83de-53957084099f):
    // WhatsApp addressed this sender by Linked ID, not phone number.
    // Without remoteJidAlt, jidToPhoneNumber(remoteJid) alone would have
    // produced the fake "+150800730968071" - the shape of the malformed
    // customer numbers actually found in the dev DB.
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: {
            remoteJid: '150800730968071@lid',
            remoteJidAlt: '33612345678@s.whatsapp.net',
            id: 'wa1',
            fromMe: false,
          },
          message: { conversation: 'salut' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ fromPhoneNumber: '+33612345678', kind: 'text', text: 'salut' });
  });

  it('drops a @lid message and reports an error when Baileys gives no remoteJidAlt', async () => {
    const errors: { context: string; error: unknown }[] = [];
    const socket = new FakeBaileysSocket();
    const directory = new FakeDirectory('+33600000001');
    const mediaStore = new FakeMediaStore();
    const transport = new BaileysTransport(
      'tenant-1',
      { creds: {}, keys: {} } as BaileysAuthState,
      () => socket,
      directory,
      mediaStore,
      async () => null,
      async () => {},
      (context, error) => errors.push({ context, error }),
    );
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [{ key: { remoteJid: '150800730968071@lid', id: 'wa1', fromMe: false }, message: { conversation: 'salut' } }],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.context).toBe('resolve phone number for inbound message');
  });

  it.each([
    ['a group message', '120363000000000000-1700000000@g.us'],
    ['a WhatsApp Status update', 'status@broadcast'],
    ['a newsletter/channel message', '120363000000000001@newsletter'],
  ])('ignores %s - not a 1:1 customer conversation', async (_label, remoteJid) => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid, id: 'wa1', fromMe: false },
          message: { conversation: 'hello everyone' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(0);
  });

  it('classifies an inbound customer reaction, keying it to the TARGET message id', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-reaction', fromMe: false },
          message: {
            reactionMessage: { key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-target', fromMe: true }, text: '❤️', senderTimestampMs: 1700000000000 },
          },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      kind: 'reaction',
      waMessageId: 'wa-target',
      reactionWaMessageId: 'wa-reaction',
      fromPhoneNumber: '+33600000002',
      text: '❤️',
      sentAt: '2023-11-14T22:13:20.000Z',
    });
  });

  it('treats an empty reaction text as a removal and still forwards it', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-reaction', fromMe: false },
          message: { reactionMessage: { key: { id: 'wa-target' }, text: '' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: 'reaction', waMessageId: 'wa-target', text: '' });
  });

  it('ignores our own reactions (fromMe) so only customer reactions are captured', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-reaction', fromMe: true },
          message: { reactionMessage: { key: { id: 'wa-target' }, text: '👍' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(0);
  });

  it('falls back to the message timestamp when the reaction has no senderTimestampMs', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-reaction', fromMe: false },
          message: { reactionMessage: { key: { id: 'wa-target' }, text: '🙏' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]?.sentAt).toBe('2023-11-14T22:13:20.000Z');
  });

  it('captures the quoted wa id from a customer text reply (contextInfo.stanzaId)', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-reply', fromMe: false },
          message: {
            extendedTextMessage: {
              text: 'oui parfait',
              contextInfo: { stanzaId: 'wa-quoted-target', participant: '33600000002@s.whatsapp.net' },
            },
          },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ kind: 'text', text: 'oui parfait', quotedWaMessageId: 'wa-quoted-target' });
  });

  it('captures the quoted wa id from a customer media reply (image contextInfo)', async () => {
    const downloadMedia: DownloadMedia = async () => ({ bytes: Buffer.from('b'), contentType: 'image/jpeg' });
    const { socket, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-img-reply', fromMe: false },
          message: { imageMessage: { mimetype: 'image/jpeg', caption: 'ça', contextInfo: { stanzaId: 'wa-quoted-img' } } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ kind: 'image', quotedWaMessageId: 'wa-quoted-img' });
  });

  it('leaves quotedWaMessageId undefined for a non-reply message', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-plain', fromMe: false },
          message: { conversation: 'bonjour' },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]?.quotedWaMessageId).toBeUndefined();
  });

  it('ignores messages with no recognizable content', async () => {
    const { socket, transport } = setup();
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });
    socket.emit('messages.upsert', {
      messages: [{ key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false }, message: {} }],
    });
    await flushMicrotasks();
    expect(received).toHaveLength(0);
  });

  it('downloads and stores inbound media, then reports mediaS3Key and the caption', async () => {
    const downloadMedia: DownloadMedia = async () => ({ bytes: Buffer.from('fake-bytes'), contentType: 'image/jpeg' });
    const { socket, mediaStore, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          message: { imageMessage: { mimetype: 'image/jpeg', caption: 'regardez ca' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      kind: 'image',
      text: 'regardez ca',
      mediaS3Key: 'tenants/tenant-1/inbound/wa1',
    });
    expect(mediaStore.uploaded).toEqual([{ key: 'tenants/tenant-1/inbound/wa1', bytes: Buffer.from('fake-bytes'), contentType: 'image/jpeg' }]);
  });

  it('still reports the message with no mediaS3Key when the media download fails', async () => {
    const downloadMedia: DownloadMedia = async () => null;
    const { socket, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa1', fromMe: false },
          message: { audioMessage: { mimetype: 'audio/ogg' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: 'audio', mediaS3Key: undefined });
  });

  it('reports a voice note duration (audioMessage.seconds) for the Inbox preview (issue #10)', async () => {
    const downloadMedia: DownloadMedia = async () => ({ bytes: Buffer.from('ogg'), contentType: 'audio/ogg' });
    const { socket, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-audio', fromMe: false },
          message: { audioMessage: { mimetype: 'audio/ogg', seconds: 7 } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ kind: 'audio', mediaDurationSec: 7, mediaFilename: undefined });
  });

  it('reports a document file name (documentMessage.fileName) for the Inbox preview (issue #10)', async () => {
    const downloadMedia: DownloadMedia = async () => ({ bytes: Buffer.from('pdf'), contentType: 'application/pdf' });
    const { socket, transport } = setup('+33600000001', downloadMedia);
    const received: InboundMessage[] = [];
    transport.onInboundMessage(async (m) => {
      received.push(m);
    });

    socket.emit('messages.upsert', {
      messages: [
        {
          key: { remoteJid: '33600000002@s.whatsapp.net', id: 'wa-doc', fromMe: false },
          message: { documentMessage: { mimetype: 'application/pdf', fileName: 'devis.pdf', caption: 'le devis' } },
          messageTimestamp: 1700000000,
        },
      ],
    });
    await flushMicrotasks();

    expect(received[0]).toMatchObject({ kind: 'document', text: 'le devis', mediaFilename: 'devis.pdf', mediaDurationSec: undefined });
  });
});

describe('BaileysTransport connection events', () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ connection: 'open' }, 'linked'],
    [{ connection: 'connecting' }, 'connecting'],
    [{ connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } }, 'banned'],
    [{ connection: 'close', lastDisconnect: { error: { output: { statusCode: 500 } } } }, 'disconnected'],
  ];

  it.each(cases)('maps %o to %s', async (update, expected) => {
    const { socket, transport } = setup();
    const events: ConnectionEvent[] = [];
    transport.onConnectionEvent(async (e) => {
      events.push(e);
    });
    socket.emit('connection.update', update);
    await flushMicrotasks();
    expect(events[0]?.state).toBe(expected);
  });

  it('threads the disconnect statusCode through so index can spot restartRequired (515)', async () => {
    const { socket, transport } = setup();
    const events: ConnectionEvent[] = [];
    transport.onConnectionEvent(async (e) => {
      events.push(e);
    });
    socket.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await flushMicrotasks();
    expect(events[0]).toMatchObject({ state: 'disconnected', statusCode: 515 });
  });
});

describe('BaileysTransport QR codes', () => {
  it('reports a QR code when Baileys emits one', async () => {
    const { socket, transport } = setup();
    const events: QrCodeEvent[] = [];
    transport.onQrCode(async (e) => {
      events.push(e);
    });
    socket.emit('connection.update', { connection: 'connecting', qr: 'raw-qr-string' });
    await flushMicrotasks();
    expect(events).toEqual([{ tenantId: 'tenant-1', qrCode: 'raw-qr-string', at: expect.any(String) }]);
  });

  it('does not report a QR code when connection.update carries none', async () => {
    const { socket, transport } = setup();
    const events: QrCodeEvent[] = [];
    transport.onQrCode(async (e) => {
      events.push(e);
    });
    socket.emit('connection.update', { connection: 'open' });
    await flushMicrotasks();
    expect(events).toEqual([]);
  });
});

describe('BaileysTransport.requestPairingCode', () => {
  it('delegates to the socket and returns the code', async () => {
    const { socket, transport } = setup();
    socket.pairingCodeResponse = 'WXYZ9876';
    const code = await transport.requestPairingCode('+33600000001');
    expect(code).toBe('WXYZ9876');
    // Must be bare E.164 digits: Baileys puts this straight into a JID, and
    // a '+' (or spaces) yields "+33...@s.whatsapp.net", which WhatsApp
    // rejects on the phone with "Couldn't link device".
    expect(socket.pairingCodeRequests).toEqual(['33600000001']);
  });

  it('strips a leading + and spaces before handing the number to Baileys', async () => {
    const { socket, transport } = setup();
    await transport.requestPairingCode('+33 6 00 00 00 01');
    expect(socket.pairingCodeRequests).toEqual(['33600000001']);
  });
});

describe('BaileysTransport auth state updates', () => {
  it('invokes onAuthStateUpdate when baileys reports creds.update', async () => {
    const { socket, authUpdates, authState } = setup();
    socket.emit('creds.update');
    await flushMicrotasks();
    expect(authUpdates).toEqual([authState]);
  });
});

describe('BaileysTransport.editMessage', () => {
  it('resolves the phone number into a jid and sends an edit envelope', async () => {
    const { socket, transport } = setup();
    await transport.editMessage('tenant-1', 'c1', 'wa1', 'corrected text');
    expect(socket.sentMessages).toEqual([
      {
        jid: '33600000001@s.whatsapp.net',
        content: { text: 'corrected text', edit: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa1', fromMe: true } },
      },
    ]);
  });
});

describe('BaileysTransport.deleteMessage', () => {
  it('resolves the phone number into a jid and sends a delete envelope', async () => {
    const { socket, transport } = setup();
    await transport.deleteMessage('tenant-1', 'c1', 'wa1');
    expect(socket.sentMessages).toEqual([
      {
        jid: '33600000001@s.whatsapp.net',
        content: { delete: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa1', fromMe: true } },
      },
    ]);
  });
});

describe('BaileysTransport.reactToMessage', () => {
  it('sends a react content keyed to the target message and returns the reaction id', async () => {
    const { socket, transport } = setup();
    const result = await transport.reactToMessage('tenant-1', 'c1', 'wa-target', '❤️', false);
    expect(socket.sentMessages).toEqual([
      {
        jid: '33600000001@s.whatsapp.net',
        content: { react: { text: '❤️', key: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-target', fromMe: false } } },
      },
    ]);
    expect(result.waMessageId).toBe('wa-1');
  });

  it('reacts to our own message with fromMe=true when targetFromMe is set', async () => {
    const { socket, transport } = setup();
    await transport.reactToMessage('tenant-1', 'c1', 'wa-mine', '👍', true);
    expect(socket.sentMessages[0]?.content).toEqual({
      react: { text: '👍', key: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-mine', fromMe: true } },
    });
  });

  it('removes a reaction by sending an empty emoji (Baileys removal semantics)', async () => {
    const { socket, transport } = setup();
    await transport.reactToMessage('tenant-1', 'c1', 'wa-target', '', false);
    expect(socket.sentMessages[0]?.content).toEqual({
      react: { text: '', key: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-target', fromMe: false } },
    });
  });

  it('logs the emoji, removal flag and full target key for a removal (CloudWatch observability)', async () => {
    const { transport, logs } = setup();
    await transport.reactToMessage('tenant-1', 'c1', 'wa-mine', '', true);
    const sent = logs.find((l) => l.msg === 'react sent');
    expect(sent?.fields).toMatchObject({
      removing: true,
      key: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-mine', fromMe: true },
      reaction_wa_message_id: 'wa-1',
    });
    // The pre-send line carries the emoji so an add can be diff'd against a removal.
    const before = logs.find((l) => l.msg === 'react send');
    expect(before?.fields).toMatchObject({ emoji: '', removing: true });
  });

  it('surfaces a react send failure through onError and rethrows for redelivery', async () => {
    const { socket, transport, errors } = setup();
    const boom = new Error('socket closed');
    socket.sendMessage = async () => {
      throw boom;
    };
    await expect(transport.reactToMessage('tenant-1', 'c1', 'wa-target', '', false)).rejects.toThrow('socket closed');
    expect(errors).toEqual([{ context: 'react removal failed', error: boom }]);
  });
});

describe('BaileysTransport.forwardMessage', () => {
  it('resends text content to a jid built straight from the destination number', async () => {
    const { socket, transport } = setup();
    const result = await transport.forwardMessage('+33612345678', { kind: 'text', text: 'à transférer' });
    expect(socket.sentMessages).toEqual([{ jid: '33612345678@s.whatsapp.net', content: { text: 'à transférer' } }]);
    expect(result.waMessageId).toBe('wa-1');
  });

  it('resends image content, downloading the media for the forward', async () => {
    const { socket, mediaStore, transport } = setup();
    const bytes = Buffer.from('fwd-image');
    mediaStore.downloadResponses.set('tenants/tenant-1/outbound/img1', bytes);
    await transport.forwardMessage('+33612345678', { kind: 'image', text: 'photo', mediaS3Key: 'tenants/tenant-1/outbound/img1' });
    expect(socket.sentMessages).toEqual([{ jid: '33612345678@s.whatsapp.net', content: { image: bytes, caption: 'photo' } }]);
  });
});

describe('BaileysTransport.markMessagesRead', () => {
  it('acks the inbound messages, resolving the chat jid, with participant undefined for a 1:1 chat', async () => {
    const { socket, transport, logs } = setup();
    await transport.markMessagesRead('tenant-1', 'c1', ['wa-in-1', 'wa-in-2']);
    expect(socket.readReceipts).toEqual([
      [
        { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-in-1', participant: undefined },
        { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-in-2', participant: undefined },
      ],
    ]);
    expect(logs).toContainEqual({ msg: 'read receipt', fields: { conversation_id: 'c1', jid: '33600000001@s.whatsapp.net', count: 2 } });
  });

  it('does nothing (no jid resolution, no socket call) for an empty batch', async () => {
    const { socket, transport } = setup();
    await transport.markMessagesRead('tenant-1', 'c1', []);
    expect(socket.readReceipts).toEqual([]);
  });
});

describe('BaileysTransport reply/quote', () => {
  it('attaches a reconstructed quoted message when quotedWaMessageId is set', async () => {
    const { socket, transport } = setup();
    await transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'text', text: 'oui', quotedWaMessageId: 'wa-quoted', quotedFromMe: false });
    expect(socket.sentMessages).toEqual([
      {
        jid: '33600000001@s.whatsapp.net',
        content: { text: 'oui' },
        options: { quoted: { key: { remoteJid: '33600000001@s.whatsapp.net', id: 'wa-quoted', fromMe: false }, message: { conversation: '' } } },
      },
    ]);
  });

  it('threads a reply to our own message with fromMe=true on the quoted key', async () => {
    const { socket, transport } = setup();
    await transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'text', text: 'suite', quotedWaMessageId: 'wa-mine', quotedFromMe: true });
    expect(socket.sentMessages[0]?.options?.quoted?.key.fromMe).toBe(true);
  });
});

describe('BaileysTransport.sendMessage location', () => {
  it('sends a location message with degrees coordinates', async () => {
    const { socket, transport } = setup();
    const result = await transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'location', latitude: 48.8566, longitude: 2.3522 });
    expect(socket.sentMessages).toEqual([
      { jid: '33600000001@s.whatsapp.net', content: { location: { degreesLatitude: 48.8566, degreesLongitude: 2.3522 } } },
    ]);
    expect(result.waMessageId).toBe('wa-1');
  });

  it('throws when a location message is missing coordinates', async () => {
    const { transport } = setup();
    await expect(transport.sendMessage({ tenantId: 'tenant-1', conversationId: 'c1', kind: 'location' })).rejects.toThrow();
  });
});

describe('BaileysTransport delivery status (messages.update)', () => {
  it.each([
    [2, 'sent'],
    [3, 'delivered'],
    [4, 'read'],
    [5, 'read'],
    [0, 'failed'],
  ] as const)('maps Baileys status %i on a fromMe message to %s', async (baileysStatus, expected) => {
    const { socket, transport } = setup();
    const updates: MessageStatusUpdate[] = [];
    transport.onMessageStatusUpdate(async (u) => {
      updates.push(u);
    });
    socket.emit('messages.update', [{ key: { id: 'wa1', fromMe: true }, update: { status: baileysStatus } }]);
    await flushMicrotasks();
    expect(updates).toEqual([{ tenantId: 'tenant-1', waMessageId: 'wa1', status: expected }]);
  });

  it('ignores a PENDING (1) status and updates with no status at all', async () => {
    const { socket, transport } = setup();
    const updates: MessageStatusUpdate[] = [];
    transport.onMessageStatusUpdate(async (u) => {
      updates.push(u);
    });
    socket.emit('messages.update', [
      { key: { id: 'wa1', fromMe: true }, update: { status: 1 } },
      { key: { id: 'wa2', fromMe: true }, update: {} },
    ]);
    await flushMicrotasks();
    expect(updates).toEqual([]);
  });

  it('ignores status updates on inbound messages (not fromMe) - those ticks are not ours', async () => {
    const { socket, transport } = setup();
    const updates: MessageStatusUpdate[] = [];
    transport.onMessageStatusUpdate(async (u) => {
      updates.push(u);
    });
    socket.emit('messages.update', [{ key: { id: 'wa1', fromMe: false }, update: { status: 4 } }]);
    await flushMicrotasks();
    expect(updates).toEqual([]);
  });
});

describe('BaileysTransport call events', () => {
  it.each(['timeout', 'reject'] as const)('reports a missed call for a %s call', async (status) => {
    const { socket, transport } = setup();
    const calls: MissedCallEvent[] = [];
    transport.onMissedCall(async (e) => {
      calls.push(e);
    });
    socket.emit('call', [{ id: 'call-1', from: '33600000002@s.whatsapp.net', status }]);
    await flushMicrotasks();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ tenantId: 'tenant-1', fromPhoneNumber: '+33600000002', callId: 'call-1' });
  });

  it.each(['offer', 'ringing', 'accept'] as const)('ignores the non-terminal/answered %s call state', async (status) => {
    const { socket, transport } = setup();
    const calls: MissedCallEvent[] = [];
    transport.onMissedCall(async (e) => {
      calls.push(e);
    });
    socket.emit('call', [{ id: 'call-1', from: '33600000002@s.whatsapp.net', status }]);
    await flushMicrotasks();
    expect(calls).toEqual([]);
  });

  it('drops a missed call and reports an error when the caller jid resolves to no phone number', async () => {
    const errors: { context: string; error: unknown }[] = [];
    const socket = new FakeBaileysSocket();
    const transport = new BaileysTransport(
      'tenant-1',
      { creds: {}, keys: {} } as BaileysAuthState,
      () => socket,
      new FakeDirectory('+33600000001'),
      new FakeMediaStore(),
      async () => null,
      async () => {},
      (context, error) => errors.push({ context, error }),
    );
    const calls: MissedCallEvent[] = [];
    transport.onMissedCall(async (e) => {
      calls.push(e);
    });
    socket.emit('call', [{ id: 'call-1', from: '150800730968071@lid', status: 'timeout' }]);
    await flushMicrotasks();
    expect(calls).toEqual([]);
    expect(errors[0]?.context).toBe('resolve missed-call phone number');
  });
});

describe('BaileysTransport read-on-phone sync (chats.update)', () => {
  it('emits a conversation-read event when a known chat is read on the phone (unreadCount 0)', async () => {
    const { socket, directory, transport } = setup();
    directory.conversationId = 'conv-42';
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: '33600000002@s.whatsapp.net', unreadCount: 0 }]);
    await flushMicrotasks();

    expect(reads).toEqual([{ tenantId: 'tenant-1', conversationId: 'conv-42' }]);
    // The chat jid was mapped to its phone number before the directory lookup.
    expect(directory.lookedUpPhoneNumbers).toEqual(['+33600000002']);
  });

  it('ignores an update whose unreadCount is undefined (a partial update that did not touch the count)', async () => {
    const { socket, directory, transport } = setup();
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: '33600000002@s.whatsapp.net' }]);
    await flushMicrotasks();

    expect(reads).toEqual([]);
    // Never even consulted the directory - nothing to clear.
    expect(directory.lookedUpPhoneNumbers).toEqual([]);
  });

  it('ignores an update with a positive unreadCount (still unread on the phone)', async () => {
    const { socket, transport } = setup();
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: '33600000002@s.whatsapp.net', unreadCount: 3 }]);
    await flushMicrotasks();

    expect(reads).toEqual([]);
  });

  it('ignores a read for a jid posé does not know (directory returns null)', async () => {
    const { socket, directory, transport } = setup();
    directory.conversationId = null;
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: '33699999999@s.whatsapp.net', unreadCount: 0 }]);
    await flushMicrotasks();

    // The directory was consulted, but with no match there is nothing to clear.
    expect(directory.lookedUpPhoneNumbers).toEqual(['+33699999999']);
    expect(reads).toEqual([]);
  });

  it.each([
    ['a group chat', '120363000000000000-1700000000@g.us'],
    ['a WhatsApp Status feed', 'status@broadcast'],
    ['a newsletter/channel', '120363000000000001@newsletter'],
  ])('ignores %s read on the phone - posé is 1:1', async (_label, jid) => {
    const { socket, directory, transport } = setup();
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: jid, unreadCount: 0 }]);
    await flushMicrotasks();

    expect(reads).toEqual([]);
    // A non-customer jid is filtered before any directory lookup.
    expect(directory.lookedUpPhoneNumbers).toEqual([]);
  });

  it('ignores a @lid chat read (no phone number resolvable from a chats.update)', async () => {
    const { socket, directory, transport } = setup();
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [{ id: '150800730968071@lid', unreadCount: 0 }]);
    await flushMicrotasks();

    expect(reads).toEqual([]);
    expect(directory.lookedUpPhoneNumbers).toEqual([]);
  });

  it('does NOT send a read receipt back - the phone already read it (no loop)', async () => {
    const { socket, transport } = setup();
    transport.onConversationReadOnPhone(async () => {});

    socket.emit('chats.update', [{ id: '33600000002@s.whatsapp.net', unreadCount: 0 }]);
    await flushMicrotasks();

    expect(socket.readReceipts).toEqual([]);
  });

  it('clears each read chat in a mixed batch, leaving still-unread and untouched chats alone', async () => {
    const { socket, directory, transport } = setup();
    directory.conversationId = 'conv-known';
    const reads: ConversationReadEvent[] = [];
    transport.onConversationReadOnPhone(async (e) => {
      reads.push(e);
    });

    socket.emit('chats.update', [
      { id: '33600000002@s.whatsapp.net', unreadCount: 0 },
      { id: '33600000003@s.whatsapp.net', unreadCount: 5 },
      { id: '33600000004@s.whatsapp.net' },
      { id: '33600000005@s.whatsapp.net', unreadCount: 0 },
    ]);
    await flushMicrotasks();

    expect(reads).toHaveLength(2);
    expect(directory.lookedUpPhoneNumbers).toEqual(['+33600000002', '+33600000005']);
  });
});
