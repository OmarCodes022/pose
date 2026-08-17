/**
 * Pluggable WhatsApp transport interface (SPEC.md §9.5). Baileys is
 * implementation #1; Meta WhatsApp Business Cloud API is implementation
 * #2 (later, per-provider). Nothing outside this module should know
 * which one a tenant uses.
 */

// 'location' is a real WhatsApp message kind (SPEC.md B1: messages.kind =
// 'location', coordinates carried on the envelope). 'system' backs the
// missed-call marker row agent_runner records (kind='system' + content
// marker) - the worker never *classifies* an inbound upsert as either, it
// only ever produces them deliberately (a location send, a missed call).
export type MessageKind = 'text' | 'image' | 'audio' | 'document' | 'location' | 'system';

// Per-message WhatsApp delivery status (the tick / double-tick), learned
// from Baileys `messages.update` and reported back on the send-result queue.
export type MessageDeliveryStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface OutboundMessage {
  tenantId: string;
  conversationId: string;
  kind: MessageKind;
  text?: string;
  mediaS3Key?: string;
  // Location sends carry coordinates instead of text/media.
  latitude?: number;
  longitude?: number;
  // Reply/quote (SPEC.md B1): the WhatsApp id of the message this one
  // quotes, plus whether that quoted message was ours (fromMe) so the
  // reconstructed quote key threads to the right stanza.
  quotedWaMessageId?: string;
  quotedFromMe?: boolean;
}

// The content of a forwarded message. Forward resends the source content to
// a new number (the worker holds no message store to reconstruct a genuine
// Baileys `forward` WAMessage from an id alone), so the producer - which can
// read the messages table - hands the content over on the envelope.
export interface ForwardContent {
  kind: MessageKind;
  text?: string;
  mediaS3Key?: string;
  latitude?: number;
  longitude?: number;
}

// A delivery-status change for one of our sent messages, already mapped off
// Baileys' numeric status enum into our string status.
export interface MessageStatusUpdate {
  tenantId: string;
  waMessageId: string;
  status: MessageDeliveryStatus;
}

// A missed/declined inbound call. The receptionist never answers, so every
// call to the number becomes one of these; agent_runner records it as a
// kind='system' message row so the app can render a missed-call card.
export interface MissedCallEvent {
  tenantId: string;
  fromPhoneNumber: string;
  callId: string;
  at: string; // ISO 8601
}

// The provider read a chat on their OWN WhatsApp app. WhatsApp syncs that read
// to the linked worker as a chats.update carrying unreadCount 0; the worker
// resolves the chat's jid to a known posé conversation and surfaces this so the
// backend can clear that conversation's unread state (the phone -> app read
// sync, the mirror of posé's own mark-read going app -> phone). No read receipt
// is sent back - the phone already read it, so this direction is one-way.
export interface ConversationReadEvent {
  tenantId: string;
  conversationId: string;
}

export interface InboundMessage {
  tenantId: string;
  // For a reaction this is the TARGET message being reacted to
  // (reactionMessage.key.id), mirroring the outbound react envelope.
  waMessageId: string;
  // A reaction's OWN message id (raw key id), so agent_runner can store it
  // in message_reactions.wa_message_id for later edit/remove. Only set for
  // kind='reaction'.
  reactionWaMessageId?: string;
  fromPhoneNumber: string;
  kind: MessageKind | 'reaction';
  text?: string;
  mediaS3Key?: string;
  // Inbox media preview (issue #10): a voice note's duration in seconds
  // (Baileys audioMessage.seconds) and a document's original file name
  // (documentMessage.fileName). Each is set only for its own media kind, so
  // the app can show "0:07" under a voice note and the file name under a doc.
  mediaDurationSec?: number;
  mediaFilename?: string;
  // WhatsApp contact identity for the posé avatar + name. Captured ONLY for a
  // real customer inbound, never the owner's own fromMe messages (whose
  // pushName is the OWNER's, not the customer's):
  //   pushName    - the contact's own WhatsApp profile / notify name (raw.pushName).
  //   contactName - the name the OWNER saved for the number in their address
  //                 book, when WhatsApp's contact sync exposes it (Contact.name).
  //   photoUrl    - the contact's profile-picture URL, or undefined when they
  //                 have none / hide it (sock.profilePictureUrl 404s). A missing
  //                 value never clears a previously captured one (agent_runner
  //                 COALESCEs), so a transient fetch failure is harmless.
  pushName?: string;
  contactName?: string;
  photoUrl?: string;
  // B1 reply/quote (inbound): when the customer's message quotes another
  // message, WhatsApp carries the quoted message's wa id on the content's
  // contextInfo.stanzaId. Forwarded so agent_runner can persist it to
  // messages.quoted_wa_message_id and the app can render the quote preview.
  // Absent when the message is not a reply.
  quotedWaMessageId?: string;
  sentAt: string; // ISO 8601
  // True when this is a message the OWNER sent from their own WhatsApp app
  // (Baileys key.fromMe), not a customer inbound. Forwarded so posé records
  // the owner's side of the conversation (author='provider'); agent_runner
  // must NOT run the AI for it and must dedupe posé's own sends. Only ever
  // set for normal chat messages - reactions/status/receipts stay filtered.
  fromMe?: boolean;
}

export type ConnectionState = 'linked' | 'connecting' | 'disconnected' | 'banned';

export interface ConnectionEvent {
  tenantId: string;
  state: ConnectionState;
  at: string; // ISO 8601
  // Baileys' DisconnectReason on a 'close' (e.g. 515 restartRequired,
  // which is emitted the instant a pair/QR link succeeds). Needed by the
  // reconnect logic to tell a successful-pairing restart apart from an
  // ordinary disconnect - the two look identical by ConnectionState alone.
  statusCode?: number;
}

// SPEC.md section 15 Phase 4 QR onboarding: emitted whenever Baileys
// has no existing linked session and generates a fresh scan code.
export interface QrCodeEvent {
  tenantId: string;
  qrCode: string;
  at: string; // ISO 8601
}

export interface Transport {
  sendMessage(message: OutboundMessage): Promise<{ waMessageId: string }>;
  sendTyping(tenantId: string, conversationId: string): Promise<void>;
  editMessage(tenantId: string, conversationId: string, waMessageId: string, newText: string): Promise<void>;
  deleteMessage(tenantId: string, conversationId: string, waMessageId: string): Promise<void>;
  // React to a message (emoji '' removes our reaction). targetFromMe says
  // whether the reacted-to message was ours, so the key reconstructs right.
  reactToMessage(
    tenantId: string,
    conversationId: string,
    waMessageId: string,
    emoji: string,
    targetFromMe: boolean,
  ): Promise<{ waMessageId: string }>;
  // Forward content to an arbitrary destination number.
  forwardMessage(toPhoneNumber: string, content: ForwardContent): Promise<{ waMessageId: string }>;
  // Send a read receipt for the customer's inbound messages (turns their
  // ticks blue). waMessageIds are the TARGET inbound messages to acknowledge.
  markMessagesRead(tenantId: string, conversationId: string, waMessageIds: string[]): Promise<void>;
  onInboundMessage(handler: (message: InboundMessage) => Promise<void>): void;
  onConnectionEvent(handler: (event: ConnectionEvent) => Promise<void>): void;
  onQrCode(handler: (event: QrCodeEvent) => Promise<void>): void;
  // Delivery/read receipts for our sent messages (the ✓ / ✓✓ ticks).
  onMessageStatusUpdate(handler: (update: MessageStatusUpdate) => Promise<void>): void;
  // Missed/declined inbound calls.
  onMissedCall(handler: (event: MissedCallEvent) => Promise<void>): void;
  // A chat the provider read on their OWN phone (Baileys chats.update with
  // unreadCount 0), already resolved to a known posé conversation - clears the
  // app's unread badge. Only fires for chats posé knows; unknown/group/status
  // jids are dropped before the handler runs.
  onConversationReadOnPhone(handler: (event: ConversationReadEvent) => Promise<void>): void;
  // QR linking inherently needs a second screen (something displays
  // the code while the phone's WhatsApp scans it) - requestPairingCode
  // is WhatsApp's own "Link with phone number" alternative: a short
  // code typed directly into WhatsApp, so onboarding works on a
  // single device. Must only be called against a fresh, unregistered
  // auth state, same precondition as the QR flow.
  requestPairingCode(phoneNumber: string): Promise<string>;
}
