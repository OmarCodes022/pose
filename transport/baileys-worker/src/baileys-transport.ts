/**
 * Real WhatsApp transport, implementation #1 behind the pluggable
 * Transport interface (transport.ts, SPEC.md section 9.5), backed by
 * @whiskeysockets/baileys. Never actually connects to WhatsApp this
 * pass (SPEC.md section 15 Phase 1 is code-only) - BaileysTransport
 * itself is exercised with a fake BaileysSocketLike; the real
 * createBaileysSocketFactory() at the bottom is the one function that
 * touches the actual library, isolated so it is the only thing left
 * to verify against a live QR scan later.
 */
import makeWASocket, {
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataSet,
  type SignalDataTypeMap,
  type SignalKeyStore,
  type WAMessage,
  type WAVersion,
} from '@whiskeysockets/baileys';
import type {
  ConnectionEvent,
  ConnectionState,
  ConversationReadEvent,
  ForwardContent,
  InboundMessage,
  MessageDeliveryStatus,
  MessageKind,
  MessageStatusUpdate,
  MissedCallEvent,
  OutboundMessage,
  QrCodeEvent,
  Transport,
} from './transport.js';
import type { ConversationDirectory } from './directory.js';
import type { Logger } from './log.js';
import type { MediaStore } from './media-store.js';

export interface BaileysAuthState {
  creds: AuthenticationCreds;
  keys: Record<string, Record<string, unknown>>;
}

// How long a captured profile-photo URL is reused before the next inbound
// message re-fetches it (6h). Long enough that a message burst costs one
// lookup, short enough that a changed photo shows up the same day.
const PHOTO_REFRESH_MS = 6 * 60 * 60 * 1000;

export interface BaileysMessageKeyLike {
  remoteJid: string;
  id: string;
  fromMe: boolean;
}

export type BaileysSendContent =
  | { text: string }
  | { text: string; edit: BaileysMessageKeyLike }
  | { delete: BaileysMessageKeyLike }
  | { image: Buffer; caption?: string }
  | { react: { text: string; key: BaileysMessageKeyLike } }
  | { location: { degreesLatitude: number; degreesLongitude: number } };

// A minimal stand-in for a Baileys WAMessage, enough to reconstruct the
// `quoted` context (its key threads the reply to the right stanza). We hold
// no message store, so the quoted body is left empty - see buildQuoted.
export interface BaileysMessageLike {
  key: BaileysMessageKeyLike;
  message: Record<string, unknown>;
}

export interface BaileysSendOptions {
  quoted?: BaileysMessageLike;
}

// One entry of a Baileys `messages.update` batch: a delivery/read receipt
// for a message, keyed by its wa id. `status` is Baileys' numeric enum
// (proto.WebMessageInfo.Status): 0 ERROR, 1 PENDING, 2 SERVER_ACK,
// 3 DELIVERY_ACK, 4 READ, 5 PLAYED.
export interface BaileysMessageUpdate {
  key?: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null };
  update?: { status?: number | null };
}

// One entry of a Baileys `call` batch. `status` walks 'offer' -> 'ringing'
// -> terminal ('timeout' | 'reject' | 'accept'). The receptionist never
// accepts, so a call resolves to 'timeout' (unanswered) or 'reject'.
export interface BaileysCallEvent {
  id: string;
  from: string;
  status: string;
}

// One entry of a Baileys `chats.update` batch: a PARTIAL Chat object, so every
// field may be absent. `id` is the chat jid; `unreadCount` is the synced unread
// count, which drops to 0 when the provider reads the chat on their own phone.
// We only ever act on an explicit 0 (chat read on the phone) - undefined means
// "this update did not touch the count" and must never clear an unread.
export interface BaileysChatUpdate {
  id?: string | null;
  unreadCount?: number | null;
}

export type DownloadMedia = (raw: unknown) => Promise<{ bytes: Buffer; contentType: string } | null>;

// A message key for a read receipt: WhatsApp threads the ack by remoteJid +
// id. participant is only set in group chats; this is a 1:1 bot, so it stays
// undefined.
export interface BaileysReadKey {
  remoteJid: string;
  id: string;
  participant: string | undefined;
}

export interface BaileysSocketLike {
  sendMessage(jid: string, content: BaileysSendContent, options?: BaileysSendOptions): Promise<{ key: { id?: string | null } } | undefined>;
  sendPresenceUpdate(type: 'composing' | 'paused', jid?: string): Promise<void>;
  readMessages(keys: BaileysReadKey[]): Promise<void>;
  requestPairingCode(phoneNumber: string): Promise<string>;
  // The contact's profile-picture URL, or throws (404 item-not-found) when they
  // have no photo or hide it from us. Optional so test fakes can omit it; the
  // real Baileys socket always provides it. 'image' = the full-size picture.
  profilePictureUrl?(jid: string, type?: 'image' | 'preview'): Promise<string | undefined>;
  ev: {
    on(event: 'messages.upsert', handler: (arg: { messages: unknown[] }) => void): void;
    on(event: 'messages.update', handler: (updates: BaileysMessageUpdate[]) => void): void;
    on(event: 'chats.update', handler: (updates: BaileysChatUpdate[]) => void): void;
    on(event: 'connection.update', handler: (arg: BaileysConnectionUpdate) => void): void;
    on(event: 'creds.update', handler: () => void): void;
    on(event: 'call', handler: (calls: BaileysCallEvent[]) => void): void;
    // Contact sync: 'contacts.upsert' carries new contacts, 'contacts.update'
    // the partial deltas, and 'messaging-history.set' the initial address-book
    // dump on link. All carry the owner's saved names, which we key by phone
    // number for the avatar's saved-contact-name tier.
    on(event: 'contacts.upsert', handler: (contacts: BaileysContact[]) => void): void;
    on(event: 'contacts.update', handler: (contacts: BaileysContact[]) => void): void;
    on(event: 'messaging-history.set', handler: (arg: { contacts?: BaileysContact[] }) => void): void;
  };
}

// One entry of a Baileys contacts.upsert / contacts.update batch. `name` is the
// name the OWNER saved in their phone's address book (synced to the linked
// device); `notify` is the contact's own push name. We keep only `name` for the
// saved-contact-name precedence tier - the push name is captured per-message
// from raw.pushName. Every field is optional (a partial update may omit any).
export interface BaileysContact {
  id?: string | null;
  name?: string | null;
  notify?: string | null;
}

export interface BaileysConnectionUpdate {
  connection?: 'open' | 'connecting' | 'close';
  lastDisconnect?: { error?: { output?: { statusCode?: number } } };
  qr?: string;
}

export type SocketFactory = (authState: BaileysAuthState) => BaileysSocketLike;

// The common content shape sendContentToJid can dispatch: an OutboundMessage
// (send/reply) or a ForwardContent both satisfy it. The quoted fields are
// optional, so ForwardContent (which has none) is assignable too.
interface SendableContent {
  kind: MessageKind;
  text?: string;
  mediaS3Key?: string;
  latitude?: number;
  longitude?: number;
  quotedWaMessageId?: string;
  quotedFromMe?: boolean;
}

export class BaileysTransport implements Transport {
  private readonly socket: BaileysSocketLike;
  private inboundHandler?: (message: InboundMessage) => Promise<void>;
  private connectionHandler?: (event: ConnectionEvent) => Promise<void>;
  private qrHandler?: (event: QrCodeEvent) => Promise<void>;
  private messageStatusHandler?: (update: MessageStatusUpdate) => Promise<void>;
  private missedCallHandler?: (event: MissedCallEvent) => Promise<void>;
  private conversationReadHandler?: (event: ConversationReadEvent) => Promise<void>;
  // The owner's saved address-book name per customer phone number, learned from
  // WhatsApp's contact sync (contacts.upsert/update). Feeds the contactName
  // precedence tier for the avatar; empty until the first sync arrives.
  private readonly savedContactNames = new Map<string, string>();
  // Per-number profile-photo cache. profilePictureUrl is an on-demand network
  // call (no event carries the actual URL - contacts.update only signals
  // 'changed'), so cache it for the socket's life and refresh at most every
  // PHOTO_REFRESH_MS, so a burst of messages does not fire a lookup each.
  private readonly photoCache = new Map<string, { url?: string; at: number }>();

  constructor(
    private readonly tenantId: string,
    private readonly authState: BaileysAuthState,
    socketFactory: SocketFactory,
    private readonly directory: ConversationDirectory,
    private readonly mediaStore: MediaStore,
    private readonly downloadMedia: DownloadMedia,
    private readonly onAuthStateUpdate: (state: BaileysAuthState) => Promise<void> = async () => {},
    // Surfaces failures from Baileys' own async event callbacks, which
    // are otherwise fire-and-forget: without this a rejected auth-state
    // save (KMS/DB blip) or a failed inbound publish (SQS blip) would be
    // swallowed silently - the worst kind of failure for a worker whose
    // whole job is to not lose messages. main() routes these to its
    // structured logger.
    private readonly onError: (context: string, error: unknown) => void = () => {},
    // Structured logger for observable, non-error events (e.g. every reaction
    // send/removal - see reactToMessage). Optional and no-op by default so
    // tests that do not care about logs construct the transport unchanged;
    // main() passes the tenant-scoped child logger so these land in CloudWatch.
    private readonly logger: Pick<Logger, 'info'> = { info: () => {} },
  ) {
    this.socket = socketFactory(authState);
    this.socket.ev.on('creds.update', () => {
      void this.onAuthStateUpdate(this.authState).catch((error) => this.onError('persist auth state (creds.update)', error));
    });
    this.socket.ev.on('messages.upsert', (arg) => this.handleInboundUpsert(arg));
    this.socket.ev.on('messages.update', (updates) => this.handleMessagesUpdate(updates));
    this.socket.ev.on('chats.update', (updates) => this.handleChatsUpdate(updates));
    this.socket.ev.on('contacts.upsert', (contacts) => this.ingestContacts(contacts));
    this.socket.ev.on('contacts.update', (contacts) => this.ingestContacts(contacts));
    // The initial address-book sync on link arrives here, not via contacts.*.
    this.socket.ev.on('messaging-history.set', (arg) => this.ingestContacts(arg?.contacts ?? []));
    this.socket.ev.on('connection.update', (arg) => this.handleConnectionUpdate(arg));
    this.socket.ev.on('call', (calls) => this.handleCallEvents(calls));
  }

  async sendMessage(message: OutboundMessage): Promise<{ waMessageId: string }> {
    const jid = await this.jidFor(message.tenantId, message.conversationId);
    return this.sendContentToJid(jid, message);
  }

  // Sends a message's content to an already-resolved jid. Shared by the
  // normal send path (jid resolved from a conversation) and forward (jid
  // built straight from a destination phone number).
  private async sendContentToJid(jid: string, content: SendableContent): Promise<{ waMessageId: string }> {
    const options = content.quotedWaMessageId
      ? { quoted: this.buildQuoted(jid, content.quotedWaMessageId, content.quotedFromMe ?? false) }
      : undefined;
    if (content.kind === 'text') {
      if (!content.text) throw new Error('text message missing text');
      const result = await this.socket.sendMessage(jid, { text: content.text }, options);
      return { waMessageId: result?.key.id ?? '' };
    }
    if (content.kind === 'image') {
      if (!content.mediaS3Key) throw new Error('image message missing mediaS3Key');
      const bytes = await this.mediaStore.download(content.mediaS3Key);
      const result = await this.socket.sendMessage(jid, { image: bytes, caption: content.text }, options);
      return { waMessageId: result?.key.id ?? '' };
    }
    if (content.kind === 'location') {
      if (content.latitude === undefined || content.longitude === undefined) {
        throw new Error('location message missing latitude/longitude');
      }
      const result = await this.socket.sendMessage(
        jid,
        { location: { degreesLatitude: content.latitude, degreesLongitude: content.longitude } },
        options,
      );
      return { waMessageId: result?.key.id ?? '' };
    }
    throw new Error(`unsupported outbound message kind for this pass: ${content.kind}`);
  }

  // Builds the minimal WAMessage Baileys needs to thread a reply. We keep no
  // message store, so only the key (remoteJid + id + fromMe) is real and the
  // quoted body is empty; WhatsApp still threads the reply by stanza id, but
  // the inline quoted-text preview may be blank until a store is added.
  private buildQuoted(jid: string, quotedWaMessageId: string, fromMe: boolean): BaileysMessageLike {
    return { key: { remoteJid: jid, id: quotedWaMessageId, fromMe }, message: { conversation: '' } };
  }

  async reactToMessage(
    tenantId: string,
    conversationId: string,
    waMessageId: string,
    emoji: string,
    targetFromMe: boolean,
  ): Promise<{ waMessageId: string }> {
    const jid = await this.jidFor(tenantId, conversationId);
    // Baileys treats an empty emoji as a reaction removal (verified against
    // 7.x: an empty `text` encodes a ReactionMessage with no text, WhatsApp's
    // removal signal) - no special path. The removal MUST reuse the exact key
    // the add used, which it does: both add and remove reach here with the
    // same (jid, waMessageId, targetFromMe), so the target key is identical.
    const key = { remoteJid: jid, id: waMessageId, fromMe: targetFromMe };
    const removing = emoji === '';
    // Log BEFORE the send: a reaction removal not landing on WhatsApp is
    // invisible from our side otherwise (no error, no send-result). This makes
    // the exact key + whether it is a removal observable in CloudWatch so the
    // add/remove keys can be diff'd against what WhatsApp actually stored.
    this.logger.info('react send', { conversation_id: conversationId, emoji, removing, key });
    try {
      const result = await this.socket.sendMessage(jid, { react: { text: emoji, key } });
      this.logger.info('react sent', { conversation_id: conversationId, removing, key, reaction_wa_message_id: result?.key.id ?? '' });
      return { waMessageId: result?.key.id ?? '' };
    } catch (error) {
      // Surface the failure through the same error channel as the other async
      // callbacks, then rethrow so the outbound loop's redelivery still applies.
      this.onError(`react ${removing ? 'removal' : 'send'} failed`, error);
      throw error;
    }
  }

  async forwardMessage(toPhoneNumber: string, content: ForwardContent): Promise<{ waMessageId: string }> {
    // The destination is an arbitrary number, not a conversation, so the jid
    // comes straight from it rather than through the directory.
    const jid = phoneNumberToJid(toPhoneNumber);
    return this.sendContentToJid(jid, content);
  }

  async sendTyping(tenantId: string, conversationId: string): Promise<void> {
    const jid = await this.jidFor(tenantId, conversationId);
    await this.socket.sendPresenceUpdate('composing', jid);
  }

  async markMessagesRead(tenantId: string, conversationId: string, waMessageIds: string[]): Promise<void> {
    // Nothing to ack (the producer only enqueues a read when there are inbound
    // ids, but guard anyway so we never resolve a jid for an empty batch).
    if (waMessageIds.length === 0) return;
    const jid = await this.jidFor(tenantId, conversationId);
    // 1:1 chat: participant is undefined; remoteJid + id identifies each message.
    const keys: BaileysReadKey[] = waMessageIds.map((id) => ({ remoteJid: jid, id, participant: undefined }));
    // A read receipt not landing is invisible from our side otherwise (no
    // error, no send-result), so log the count + jid for CloudWatch.
    this.logger.info('read receipt', { conversation_id: conversationId, jid, count: keys.length });
    await this.socket.readMessages(keys);
  }

  async editMessage(tenantId: string, conversationId: string, waMessageId: string, newText: string): Promise<void> {
    const jid = await this.jidFor(tenantId, conversationId);
    await this.socket.sendMessage(jid, { text: newText, edit: { remoteJid: jid, id: waMessageId, fromMe: true } });
  }

  async deleteMessage(tenantId: string, conversationId: string, waMessageId: string): Promise<void> {
    const jid = await this.jidFor(tenantId, conversationId);
    await this.socket.sendMessage(jid, { delete: { remoteJid: jid, id: waMessageId, fromMe: true } });
  }

  onInboundMessage(handler: (message: InboundMessage) => Promise<void>): void {
    this.inboundHandler = handler;
  }

  onConnectionEvent(handler: (event: ConnectionEvent) => Promise<void>): void {
    this.connectionHandler = handler;
  }

  onQrCode(handler: (event: QrCodeEvent) => Promise<void>): void {
    this.qrHandler = handler;
  }

  onMessageStatusUpdate(handler: (update: MessageStatusUpdate) => Promise<void>): void {
    this.messageStatusHandler = handler;
  }

  onMissedCall(handler: (event: MissedCallEvent) => Promise<void>): void {
    this.missedCallHandler = handler;
  }

  onConversationReadOnPhone(handler: (event: ConversationReadEvent) => Promise<void>): void {
    this.conversationReadHandler = handler;
  }

  async requestPairingCode(phoneNumber: string): Promise<string> {
    // Baileys feeds this straight into jidEncode WITHOUT stripping, so a
    // leading '+' (or spaces) yields a malformed JID like
    // "+33600000000@s.whatsapp.net". WhatsApp cannot match that number and
    // rejects the link on the phone with "Couldn't link device. Check the
    // phone number is correct" - the persistent, misleading failure. It
    // wants bare E.164 digits (country code + number, no '+'), the same
    // normalisation phoneNumberToJid already does for message JIDs.
    return this.socket.requestPairingCode(phoneNumber.replace(/\D/g, ''));
  }

  private async jidFor(tenantId: string, conversationId: string): Promise<string> {
    const phoneNumber = await this.directory.getCustomerPhoneNumber(tenantId, conversationId);
    return phoneNumberToJid(phoneNumber);
  }

  private handleInboundUpsert(arg: { messages: unknown[] }): void {
    for (const raw of arg.messages) {
      // Per-message catch: one message that fails to download/publish
      // must not take down the batch or the process. It is dropped with
      // a log rather than crashing - WhatsApp will not redeliver it, but
      // one lost message beats a dead worker losing all of them.
      void this.processInboundRaw(raw as RawBaileysMessage).catch((error) => this.onError('process inbound message', error));
    }
  }

  private async processInboundRaw(raw: RawBaileysMessage): Promise<void> {
    const message = await this.fromBaileysMessage(raw);
    if (message) await this.inboundHandler?.(message);
  }

  private async fromBaileysMessage(raw: RawBaileysMessage): Promise<InboundMessage | null> {
    // fromMe is a message the OWNER sent from their own WhatsApp app. We used
    // to drop every one; instead we forward normal chat messages so posé
    // records the owner's side of the conversation (agent_runner stores them
    // as author='provider' and dedupes posé's own echoes). Reactions, delivery
    // receipts and calls the owner makes keep their existing fromMe handling
    // (reactions dropped below, receipts via messages.update, calls via 'call')
    // so B1 does not regress.
    const fromMe = raw.key?.fromMe ?? false;
    const remoteJid = raw.key?.remoteJid;
    if (!remoteJid) return null;

    // This is a 1:1 AI receptionist, not a group/broadcast/channel bot -
    // group chats (`<id>-<ts>@g.us`), WhatsApp Status updates
    // (`status@broadcast`) and newsletters/channels (`@newsletter`) are
    // not a "customer". Before this check, jidToPhoneNumber blindly
    // reformatted any of these as "+<jid-local-part>" - e.g. a group's
    // `<id>-<ts>@g.us` became the malformed "+201000000000-1585254753"
    // found in the dev DB (tenant 1c33c587-98f2-4c91-83de-53957084099f) -
    // creating a bogus customer/conversation for a chat that was never a
    // real customer. Filtered here so none of that ever reaches the
    // directory/DB.
    if (isNonCustomerJid(remoteJid)) return null;

    const waMessageId = raw.key?.id ?? '';
    const timestampSeconds = Number(raw.messageTimestamp) || Math.floor(Date.now() / 1000);
    const sentAt = new Date(timestampSeconds * 1000).toISOString();
    const fromPhoneNumber = resolvePhoneNumber(remoteJid, raw.key?.remoteJidAlt);
    if (!fromPhoneNumber) {
      // WhatsApp's LID (privacy addressing) system: current clients often
      // address 1:1 chats by a Linked ID (`<lid>@lid`) instead of the
      // phone number - jidToPhoneNumber(remoteJid) alone then produced a
      // fake "+<lid>" 14-15 digit "phone number" (confirmed against the
      // dev DB: +185234070966352, +63754544886008, +88343249453164 for
      // this same tenant), which was stored as the customer's number
      // (wrong Inbox display) and then fed straight back into
      // phoneNumberToJid for the reply - an address nothing on WhatsApp
      // owns, so the AI's reply silently never arrived. Baileys 7.x
      // resolves the real number for us on the message key as
      // `remoteJidAlt` (populated from the `sender_pn` stanza attribute -
      // see node_modules/@whiskeysockets/baileys/lib/Utils/
      // decode-wa-message.js) for essentially every real 1:1 chat; the
      // rare case where WhatsApp did not send one is not something we can
      // safely invent a number for, so the message is dropped (with a
      // log) rather than poisoning a customer record with garbage again.
      this.onError('resolve phone number for inbound message', new Error(`no phone number available for jid ${remoteJid}`));
      return null;
    }
    const content = raw.message ?? {};

    // Inbound reaction: the customer reacted to a message. Baileys delivers
    // it as a messages.upsert whose message is a reactionMessage. The id that
    // matters is the TARGET being reacted to (reactionMessage.key.id), NOT
    // this reaction's own id (raw.key.id) - agent_runner keys the reaction
    // off the target. An empty text is WhatsApp's "reaction removed" signal.
    if (content.reactionMessage) {
      // The owner's OWN reactions (fromMe) are not ingested here - reacting is
      // handled through the outbound react path, so forwarding them would
      // double-count. Only a customer's reaction reaches message_reactions.
      if (fromMe) return null;
      const targetId = content.reactionMessage.key?.id;
      if (!targetId) {
        this.onError('resolve inbound reaction target', new Error('reactionMessage has no target key id'));
        return null;
      }
      return {
        tenantId: this.tenantId,
        waMessageId: targetId,
        reactionWaMessageId: waMessageId,
        fromPhoneNumber,
        kind: 'reaction',
        text: content.reactionMessage.text ?? '',
        sentAt: reactionTimestampToIso(content.reactionMessage.senderTimestampMs) ?? sentAt,
      };
    }

    const kind = classifyKind(content);
    if (!kind) return null;

    const quotedWaMessageId = extractQuotedWaMessageId(content);

    // Contact identity for the posé avatar + name (push name, the owner's saved
    // contact name, profile-photo URL). Captured only for a real customer
    // inbound: on a fromMe message the sender is the OWNER, so their pushName
    // is not the customer's and the photo lookup is skipped entirely.
    const identity = fromMe ? {} : await this.captureContactIdentity(fromPhoneNumber, raw.pushName);

    if (kind === 'text') {
      const text = content.conversation ?? content.extendedTextMessage?.text;
      return { tenantId: this.tenantId, waMessageId, fromPhoneNumber, kind, text, quotedWaMessageId, sentAt, fromMe, ...identity };
    }

    const mediaS3Key = await this.downloadAndStoreInboundMedia(raw, waMessageId);
    const caption = kind === 'image' ? content.imageMessage?.caption : kind === 'document' ? content.documentMessage?.caption : undefined;
    // Inbox media preview (issue #10): a voice note carries its length, a
    // document its file name. `?? undefined` keeps a real 0-second value as 0
    // (nullish only replaces null/undefined) while dropping missing fields.
    const mediaDurationSec = kind === 'audio' ? content.audioMessage?.seconds ?? undefined : undefined;
    const mediaFilename = kind === 'document' ? content.documentMessage?.fileName ?? undefined : undefined;
    return { tenantId: this.tenantId, waMessageId, fromPhoneNumber, kind, text: caption, mediaS3Key, mediaDurationSec, mediaFilename, quotedWaMessageId, sentAt, fromMe, ...identity };
  }

  private async downloadAndStoreInboundMedia(raw: RawBaileysMessage, waMessageId: string): Promise<string | undefined> {
    const downloaded = await this.downloadMedia(raw);
    if (!downloaded) return undefined;
    const key = `tenants/${this.tenantId}/inbound/${waMessageId}`;
    await this.mediaStore.upload(key, downloaded.bytes, downloaded.contentType);
    return key;
  }

  // The three identity signals for a customer inbound: their own push name, the
  // owner's saved contact name (from the synced address book), and their
  // profile-photo URL. Only the fields we actually have are returned, so a
  // spread never overwrites a stored value with undefined downstream.
  private async captureContactIdentity(
    phoneNumber: string,
    pushName?: string | null,
  ): Promise<{ pushName?: string; contactName?: string; photoUrl?: string }> {
    const identity: { pushName?: string; contactName?: string; photoUrl?: string } = {};
    if (pushName) identity.pushName = pushName;
    const contactName = this.savedContactNames.get(phoneNumber);
    if (contactName) identity.contactName = contactName;
    const photoUrl = await this.resolveProfilePhotoUrl(phoneNumber);
    if (photoUrl) identity.photoUrl = photoUrl;
    return identity;
  }

  // Records the owner's saved address-book names from a contacts.upsert/update
  // batch, keyed by phone number. Only Contact.name (the saved label) is kept -
  // Contact.notify is the contact's own push name, captured per-message. A
  // contact whose jid has no resolvable number (e.g. a bare @lid) is skipped.
  private ingestContacts(contacts: BaileysContact[]): void {
    for (const contact of contacts) {
      if (!contact?.id) continue;
      const name = contact.name?.trim();
      if (!name) continue;
      const phoneNumber = resolvePhoneNumber(contact.id, null);
      if (phoneNumber) this.savedContactNames.set(phoneNumber, name);
    }
  }

  // The contact's profile-picture URL, cached per number and refreshed at most
  // every PHOTO_REFRESH_MS. Baileys throws when the contact has no photo or
  // hides it from us - a normal case, so a throw resolves to "no photo"
  // (undefined) rather than an error, and the negative result is cached too.
  private async resolveProfilePhotoUrl(phoneNumber: string): Promise<string | undefined> {
    const cached = this.photoCache.get(phoneNumber);
    if (cached && Date.now() - cached.at < PHOTO_REFRESH_MS) return cached.url;
    let url: string | undefined;
    try {
      url = (await this.socket.profilePictureUrl?.(phoneNumberToJid(phoneNumber), 'image')) ?? undefined;
    } catch {
      url = undefined;
    }
    this.photoCache.set(phoneNumber, { url, at: Date.now() });
    return url;
  }

  private handleConnectionUpdate(arg: BaileysConnectionUpdate): void {
    if (arg.qr) {
      void this.qrHandler?.({ tenantId: this.tenantId, qrCode: arg.qr, at: new Date().toISOString() });
    }
    const state = toConnectionState(arg);
    if (state) {
      const statusCode = arg.lastDisconnect?.error?.output?.statusCode;
      void this.connectionHandler?.({ tenantId: this.tenantId, state, at: new Date().toISOString(), statusCode });
    }
  }

  // Delivery/read receipts. Baileys emits these for messages WE sent, so we
  // gate on key.fromMe: a status change on an inbound message is not a tick
  // we own. PENDING (and any unmapped status) is skipped - there is nothing
  // to report until the server acknowledges.
  private handleMessagesUpdate(updates: BaileysMessageUpdate[]): void {
    for (const update of updates) {
      if (!update.key?.fromMe) continue;
      const rawStatus = update.update?.status;
      if (rawStatus === undefined || rawStatus === null) continue;
      const status = toMessageStatus(rawStatus);
      if (!status) continue;
      const waMessageId = update.key.id;
      if (!waMessageId) continue;
      void this.messageStatusHandler?.({ tenantId: this.tenantId, waMessageId, status }).catch((error) =>
        this.onError('publish message status', error),
      );
    }
  }

  // Phone -> app read sync. When the provider reads a chat on their OWN
  // WhatsApp, WhatsApp syncs it to this linked device as a chats.update whose
  // synced Chat carries unreadCount 0. We surface that as a conversation-read
  // event so the backend clears posé's unread badge. Deliberately NO
  // readMessages call here: the chat is already read on the phone, so acking it
  // back would be a pointless round-trip (and risks a self-inflicted loop).
  private handleChatsUpdate(updates: BaileysChatUpdate[]): void {
    for (const update of updates) {
      // Only an explicit 0 is "read on the phone". A partial update that did
      // not include unreadCount (undefined/null) or that reports a positive
      // count is NOT a read - never clear an unread on those.
      if (update.unreadCount !== 0) continue;
      const jid = update.id;
      if (!jid) continue;
      // posé is 1:1: a group/status/newsletter chat is never a customer
      // conversation, same filter the inbound path applies.
      if (isNonCustomerJid(jid)) continue;
      void this.resolveAndEmitConversationRead(jid).catch((error) =>
        this.onError('resolve conversation read on phone', error),
      );
    }
  }

  private async resolveAndEmitConversationRead(jid: string): Promise<void> {
    // A plain @s.whatsapp.net chat jid IS the phone number; a @lid chat has no
    // number to resolve from a chats.update (no remoteJidAlt on a Chat), so it
    // is dropped rather than guessed. Either way an unresolvable/unknown chat
    // simply never clears anything.
    const phoneNumber = resolvePhoneNumber(jid, undefined);
    if (!phoneNumber) return;
    const conversationId = await this.directory.getConversationIdForPhoneNumber(this.tenantId, phoneNumber);
    if (!conversationId) return;
    await this.conversationReadHandler?.({ tenantId: this.tenantId, conversationId });
  }

  // Inbound calls. The receptionist never answers, so a call resolves to
  // 'timeout' (unanswered) or 'reject'; either is recorded as a missed call.
  // The pre-terminal 'offer'/'ringing' states are ignored so exactly one
  // missed-call row is produced per call.
  private handleCallEvents(calls: BaileysCallEvent[]): void {
    for (const call of calls) {
      if (call.status !== 'timeout' && call.status !== 'reject') continue;
      const fromPhoneNumber = resolvePhoneNumber(call.from, undefined);
      if (!fromPhoneNumber) {
        this.onError('resolve missed-call phone number', new Error(`no phone number available for call from ${call.from}`));
        continue;
      }
      void this.missedCallHandler?.({ tenantId: this.tenantId, fromPhoneNumber, callId: call.id, at: new Date().toISOString() }).catch(
        (error) => this.onError('publish missed call', error),
      );
    }
  }
}

// Baileys' numeric message status (proto.WebMessageInfo.Status) mapped to
// our delivery-status strings. ERROR -> failed; SERVER_ACK -> sent;
// DELIVERY_ACK -> delivered; READ/PLAYED -> read. PENDING (1) and anything
// unrecognised map to null (nothing to report yet).
function toMessageStatus(status: number): MessageDeliveryStatus | null {
  switch (status) {
    case 0:
      return 'failed';
    case 2:
      return 'sent';
    case 3:
      return 'delivered';
    case 4:
    case 5:
      return 'read';
    default:
      return null;
  }
}

function phoneNumberToJid(phoneNumber: string): string {
  return `${phoneNumber.replace(/^\+/, '')}@s.whatsapp.net`;
}

function jidToPhoneNumber(jid: string): string {
  return `+${jid.split('@')[0]!.split(':')[0]}`;
}

// Chats that are never a 1:1 customer for this receptionist bot: a
// group's `<id>-<ts>@g.us`, WhatsApp Status (`status@broadcast`), and
// newsletters/channels (`@newsletter`). None of these carry a
// per-customer phone number worth resolving in the first place.
function isNonCustomerJid(remoteJid: string): boolean {
  return remoteJid === 'status@broadcast' || remoteJid.endsWith('@g.us') || remoteJid.endsWith('@newsletter');
}

// Resolves the real E.164 phone number for an inbound sender. A plain
// `@s.whatsapp.net` jid already IS the phone number. A `@lid` jid is
// WhatsApp's privacy-addressing Linked ID - not a phone number at all -
// so the real number must come from `remoteJidAlt`, which Baileys 7.x
// populates from the `sender_pn` stanza attribute WhatsApp sends
// alongside almost every 1:1 lid-addressed message (see
// decode-wa-message.js: extractAddressingContext). Returns null rather
// than fabricating a number when no alt is available.
function resolvePhoneNumber(remoteJid: string, remoteJidAlt?: string | null): string | null {
  if (remoteJid.endsWith('@lid')) {
    return remoteJidAlt ? jidToPhoneNumber(remoteJidAlt) : null;
  }
  return jidToPhoneNumber(remoteJid);
}

interface RawBaileysMessage {
  key?: { remoteJid?: string | null; remoteJidAlt?: string | null; id?: string | null; fromMe?: boolean | null };
  // The sender's own WhatsApp profile / notify name, set by WhatsApp on the
  // envelope of an inbound message. Only meaningful for a customer message -
  // on a fromMe (owner) message this is the OWNER's name, so it is ignored there.
  pushName?: string | null;
  message?: {
    conversation?: string;
    // contextInfo.stanzaId is the wa id of the message this one quotes/replies
    // to (present on extendedText and each media type when it is a reply).
    extendedTextMessage?: { text?: string; contextInfo?: BaileysContextInfo };
    imageMessage?: { mimetype?: string; caption?: string; contextInfo?: BaileysContextInfo };
    // seconds = voice-note/audio duration; fileName = document's original name.
    // Both surfaced on the message for the Inbox media preview (issue #10).
    audioMessage?: { mimetype?: string; seconds?: number | null; contextInfo?: BaileysContextInfo };
    documentMessage?: { mimetype?: string; caption?: string; fileName?: string | null; contextInfo?: BaileysContextInfo };
    // A customer reacting to a message: `key.id` is the TARGET message,
    // `text` is the emoji ('' = removed), `senderTimestampMs` is when they
    // reacted (milliseconds; may arrive as a Long-like value).
    reactionMessage?: {
      key?: { id?: string | null; remoteJid?: string | null; fromMe?: boolean | null };
      text?: string;
      senderTimestampMs?: number | string | null;
    };
  } | null;
  messageTimestamp?: number | string | null;
}

// The reply/quote context WhatsApp attaches to a message's content when it
// quotes another. stanzaId is the quoted message's wa id; participant is who
// authored it (unused for a 1:1 chat, kept for completeness).
interface BaileysContextInfo {
  stanzaId?: string | null;
  participant?: string | null;
}

// Pulls the quoted message's wa id off whichever content type carries it.
// WhatsApp puts contextInfo on the specific message type (extendedText for a
// text reply, imageMessage for a photo reply, and so on), so we look across
// them and return the first stanzaId found, or undefined when not a reply.
function extractQuotedWaMessageId(content: NonNullable<RawBaileysMessage['message']>): string | undefined {
  const contextInfo =
    content.extendedTextMessage?.contextInfo ??
    content.imageMessage?.contextInfo ??
    content.documentMessage?.contextInfo ??
    content.audioMessage?.contextInfo;
  return contextInfo?.stanzaId ?? undefined;
}

// A reaction's own millisecond timestamp -> ISO, or undefined when absent or
// unparseable (the caller then falls back to the message-level sent time).
function reactionTimestampToIso(ms?: number | string | null): string | undefined {
  if (ms === undefined || ms === null) return undefined;
  const millis = Number(ms);
  if (!Number.isFinite(millis) || millis <= 0) return undefined;
  return new Date(millis).toISOString();
}

function classifyKind(content: NonNullable<RawBaileysMessage['message']>): MessageKind | null {
  if (typeof content.conversation === 'string' || content.extendedTextMessage?.text) return 'text';
  if (content.imageMessage) return 'image';
  if (content.audioMessage) return 'audio';
  if (content.documentMessage) return 'document';
  return null;
}

function toConnectionState(update: BaileysConnectionUpdate): ConnectionState | null {
  if (update.connection === 'open') return 'linked';
  if (update.connection === 'connecting') return 'connecting';
  if (update.connection === 'close') {
    // 401 is Baileys' logged-out signal (SPEC.md section 9.4): distinguish
    // a real ban/logout from an ordinary network flap.
    return update.lastDisconnect?.error?.output?.statusCode === 401 ? 'banned' : 'disconnected';
  }
  return null;
}

/**
 * Wraps a plain {category: {id: value}} object - the shape we persist
 * as JSON through EncryptedPgSessionRepository - as a Baileys
 * SignalKeyStore. Mutates `keys` in place so the caller's authState
 * object stays the single source of truth to persist from.
 */
function makeObjectSignalKeyStore(keys: Record<string, Record<string, unknown>>): SignalKeyStore {
  return {
    get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
      const category = keys[type as string] ?? {};
      const result = {} as { [id: string]: SignalDataTypeMap[T] };
      for (const id of ids) {
        if (category[id] !== undefined) result[id] = category[id] as SignalDataTypeMap[T];
      }
      return result;
    },
    set: async (data: SignalDataSet) => {
      for (const type of Object.keys(data)) {
        keys[type] ??= {};
        const category = data[type as keyof SignalDataSet] ?? {};
        for (const [id, value] of Object.entries(category)) {
          if (value === null) delete keys[type]![id];
          else keys[type]![id] = value;
        }
      }
    },
    clear: async () => {
      for (const key of Object.keys(keys)) delete keys[key];
    },
  };
}

/**
 * The current WhatsApp Web protocol version, fetched from WhatsApp at
 * startup. makeWASocket without this uses the version BUNDLED into the
 * installed Baileys build, which goes stale the moment Meta bumps the
 * protocol - WhatsApp then rejects the login handshake with a 405
 * "Connection Failure" and the session can never reconnect. Best-effort:
 * a fetch failure falls back to the bundled version (undefined).
 */
export async function fetchWaVersion(logger?: {
  info?: (msg: string, fields?: Record<string, unknown>) => void;
  warn?: (msg: string, fields?: Record<string, unknown>) => void;
}): Promise<WAVersion | undefined> {
  try {
    const { version, isLatest } = await fetchLatestBaileysVersion();
    logger?.info?.('resolved WhatsApp web version', { version: version.join('.'), isLatest });
    return version;
  } catch (error) {
    logger?.warn?.('could not fetch latest WhatsApp version; using the bundled default', { error });
    return undefined;
  }
}

/** The one real, un-exercised-this-pass boundary: actually calls makeWASocket. */
export function createBaileysSocketFactory(
  logger?: Parameters<typeof makeCacheableSignalKeyStore>[1],
  version?: WAVersion,
): SocketFactory {
  return (authState: BaileysAuthState): BaileysSocketLike => {
    const auth: AuthenticationState = {
      creds: authState.creds,
      keys: makeCacheableSignalKeyStore(makeObjectSignalKeyStore(authState.keys), logger),
    };
    // qrTimeout is NOT just about QR display: even in phone-pairing-code
    // mode WhatsApp sends a pair-device stanza, so Baileys always runs its
    // internal QR-ref timer, and when it expires it ends the WHOLE socket
    // (DisconnectReason.timedOut, "QR refs attempts ended") - tearing down
    // the in-flight pairing before pair-success can arrive. The library
    // default (60s first ref + 20s x5 = ~160s total) killed every pairing
    // attempt before a human could plausibly finish typing the code into
    // WhatsApp. Raise it so each of the ~6 refs gets a realistic window
    // (~9min total), letting the pairing actually complete.
    return makeWASocket({ auth, version, qrTimeout: 90_000 }) as unknown as BaileysSocketLike;
  };
}

/**
 * The other real, un-exercised-this-pass boundary: actually calls
 * Baileys' downloadMediaMessage to fetch and decrypt inbound media
 * bytes. Swallows download failures into a null result rather than
 * throwing - a media message we could not fetch still gets recorded
 * as a message (just without mediaS3Key), rather than dropping the
 * whole inbound event.
 */
export function createBaileysMediaDownloader(): DownloadMedia {
  return async (raw: unknown) => {
    try {
      const bytes = await downloadMediaMessage(raw as WAMessage, 'buffer', {});
      const contentType = mimetypeOf(raw as RawBaileysMessage) ?? 'application/octet-stream';
      return { bytes, contentType };
    } catch {
      return null;
    }
  };
}

function mimetypeOf(raw: RawBaileysMessage): string | undefined {
  const content = raw.message ?? {};
  return content.imageMessage?.mimetype ?? content.audioMessage?.mimetype ?? content.documentMessage?.mimetype;
}
