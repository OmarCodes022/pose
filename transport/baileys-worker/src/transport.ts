/**
 * Pluggable WhatsApp transport interface (SPEC.md §9.5). Baileys is
 * implementation #1; Meta WhatsApp Business Cloud API is implementation
 * #2 (later, per-provider). Nothing outside this module should know
 * which one a tenant uses.
 */

export type MessageKind = 'text' | 'image' | 'audio' | 'document';

export interface OutboundMessage {
  tenantId: string;
  conversationId: string;
  kind: MessageKind;
  text?: string;
  mediaS3Key?: string;
}

export interface InboundMessage {
  tenantId: string;
  waMessageId: string;
  fromPhoneNumber: string;
  kind: MessageKind | 'reaction';
  text?: string;
  mediaS3Key?: string;
  sentAt: string; // ISO 8601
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
  onInboundMessage(handler: (message: InboundMessage) => Promise<void>): void;
  onConnectionEvent(handler: (event: ConnectionEvent) => Promise<void>): void;
  onQrCode(handler: (event: QrCodeEvent) => Promise<void>): void;
  // QR linking inherently needs a second screen (something displays
  // the code while the phone's WhatsApp scans it) - requestPairingCode
  // is WhatsApp's own "Link with phone number" alternative: a short
  // code typed directly into WhatsApp, so onboarding works on a
  // single device. Must only be called against a fresh, unregistered
  // auth state, same precondition as the QR flow.
  requestPairingCode(phoneNumber: string): Promise<string>;
}
