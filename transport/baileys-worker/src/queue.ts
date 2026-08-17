/**
 * SQS wiring behind a small interface (SPEC.md section 11.1/11.3), so
 * worker logic is testable with an in-memory fake. publishInbound
 * feeds inbound-queue (keyed by phone number - see InboundEnvelope);
 * consumeOutbound drains outbound-queue (FIFO, group id =
 * conversationId) - the Baileys worker is the consumer on that side,
 * agent-runner and api are the producers. publishSendResult feeds
 * send-result-queue (SPEC.md section 10.2 edit/delete own sent
 * messages) - the one write this worker makes back towards
 * agent-runner, since it cannot touch the messages table directly
 * (section 8.2).
 *
 * Both InboundEnvelope and OutboundEnvelope are snake_case, matching the
 * real JSON the Python consumer/producers (agent_runner, api) exchange via
 * json.dumps()/json.loads(). Inbound was camelCase historically, which made
 * agent_runner crash on KeyError('tenant_id') and dead-letter every inbound
 * message - fixed here so field names line up across the queue.
 */
import { DeleteMessageCommand, ReceiveMessageCommand, SendMessageCommand } from '@aws-sdk/client-sqs';
import type { MessageKind } from './transport.js';

// Structural, not the concrete SQSClient type, so a real SQSClient
// satisfies it in production and a plain fake satisfies it in tests -
// no `as unknown as` casts needed either side.
export interface SqsLike {
  send(command: unknown): Promise<any>;
}

export interface InboundEnvelope {
  tenant_id: string;
  // Baileys only ever gives us a phone number, never a conversation_id -
  // agent-runner resolves/creates the conversation for a phone number on
  // the other side of the queue (resolve_conversation in its handler).
  from_phone_number: string;
  // For kind='reaction' this is the TARGET message being reacted to; for a
  // missed call it doubles as the dedupe key; otherwise the message's id.
  wa_message_id: string;
  // 'reaction' is not a stored message kind - it upserts message_reactions
  // (actor='customer') keyed by the target wa_message_id; content is the
  // emoji ('' = the customer removed their reaction).
  kind: MessageKind | 'reaction';
  content: string;
  media_s3_key?: string;
  // Inbox media preview (issue #10): a voice note's duration in seconds and a
  // document's original file name, forwarded so agent_runner persists them on
  // the message row and the conversations list can show "0:07" / the file name.
  media_duration_sec?: number;
  media_filename?: string;
  // WhatsApp contact identity for the posé avatar + name (posé contact sheet):
  // the contact's own push name, the owner's saved address-book name for the
  // number, and their profile-photo URL. Each is present only when captured
  // this delivery; agent_runner COALESCEs so a gap never wipes a stored value.
  push_name?: string;
  contact_name?: string;
  photo_url?: string;
  // A reaction's own message id (agent_runner stores it in
  // message_reactions.wa_message_id). Only present for kind='reaction'.
  reaction_wa_message_id?: string;
  // B1 reply/quote (inbound): the wa id of the message this one quotes, taken
  // from the message's contextInfo.stanzaId. agent_runner persists it to
  // messages.quoted_wa_message_id so the app renders the quote preview.
  // Absent when the message is not a reply.
  quoted_wa_message_id?: string;
  // True when the OWNER sent this from their own WhatsApp app (key.fromMe),
  // rather than a customer inbound. agent_runner records it with
  // author='provider', skips the AI reply, and dedupes posé's own sends
  // (which are also fromMe) by wa_message_id / recent content. Absent (or
  // false) for ordinary customer messages. Only set for normal chat
  // messages - reactions/status/missed-calls keep their own fromMe handling.
  from_me?: boolean;
  sent_at: string;
}

// The phone -> app read sync marker. The provider read a chat on their OWN
// WhatsApp (Baileys chats.update, unreadCount 0), which the worker already
// resolved to a known conversation via the directory - so this carries the
// conversation_id directly, NOT a phone number, and none of the message fields.
// It rides the same inbound queue every other inbound event takes, tagged with
// `type` so the Python consumer routes it to an unread-clear (agent_runner:
// clear_conversation_unread) instead of a message insert - no AI, and no
// outbound read receipt (the phone already read it; this direction is one-way).
export interface ReadSyncEnvelope {
  type: 'read_sync';
  tenant_id: string;
  conversation_id: string;
}

// What the inbound queue can carry: a real inbound message/event
// (InboundEnvelope) or a read-sync marker (ReadSyncEnvelope). Distinguished on
// the Python side by the presence of `type` (only read_sync sets it).
export type InboundQueueEnvelope = InboundEnvelope | ReadSyncEnvelope;

export interface SendOutboundEnvelope {
  action: 'send';
  tenant_id: string;
  conversation_id: string;
  message_id: string;
  kind: MessageKind;
  text: string;
  media_s3_key?: string;
  // B1 reply/quote: WhatsApp id of the message this one quotes, plus
  // whether that quoted message was ours (fromMe) so the worker can
  // reconstruct the quote key that threads to the right stanza.
  quoted_wa_message_id?: string;
  quoted_from_me?: boolean;
  // B1 location send (kind='location'): coordinates instead of text/media.
  latitude?: number;
  longitude?: number;
}

// B1 reaction: react to a message (or edit/remove our own reaction).
// emoji '' removes. wa_message_id is the TARGET message being reacted to.
export interface ReactOutboundEnvelope {
  action: 'react';
  tenant_id: string;
  conversation_id: string;
  message_id: string; // our messages.id of the target (for the reactions row)
  wa_message_id: string; // target message's WhatsApp id
  emoji: string; // '' = remove
  // Whether the TARGET message was ours (fromMe). Reacting to the
  // customer's message (false) is the common case; defaults to false.
  target_from_me?: boolean;
}

// B1 forward: forward a message to another number. The worker keeps no
// message store, so a genuine Baileys `forward` WAMessage cannot be rebuilt
// from wa_message_id alone - the producer (which can read the messages
// table) copies the source content onto the envelope and the worker resends
// it to the destination.
export interface ForwardOutboundEnvelope {
  action: 'forward';
  tenant_id: string;
  conversation_id: string;
  message_id: string; // source messages.id
  wa_message_id: string; // source message's WhatsApp id
  to_phone_number: string; // destination (E.164)
  // Source content to resend (populated by the producer from the row).
  kind: MessageKind;
  text?: string;
  media_s3_key?: string;
  latitude?: number;
  longitude?: number;
}

export interface EditOutboundEnvelope {
  action: 'edit';
  tenant_id: string;
  conversation_id: string;
  message_id: string;
  wa_message_id: string;
  text: string;
}

export interface DeleteOutboundEnvelope {
  action: 'delete';
  tenant_id: string;
  conversation_id: string;
  message_id: string;
  wa_message_id: string;
}

// B1 read receipt: the operator opened the chat in posé, so acknowledge the
// customer's recent inbound messages on WhatsApp - this is what turns their
// ticks blue. Carries the TARGET inbound wa ids to mark read; there is no
// message row of our own here (nothing to send), so no message_id and no
// send-result.
export interface ReadOutboundEnvelope {
  action: 'read';
  tenant_id: string;
  conversation_id: string;
  wa_message_ids: string[];
}

export type OutboundEnvelope =
  | SendOutboundEnvelope
  | EditOutboundEnvelope
  | DeleteOutboundEnvelope
  | ReactOutboundEnvelope
  | ForwardOutboundEnvelope
  | ReadOutboundEnvelope;

export interface SendResultEnvelope {
  tenant_id: string;
  message_id: string;
  wa_message_id: string;
}

// B1 delivery status: the worker learns ✓/✓✓ from Baileys `messages.update`
// (keyed by wa_message_id, not our message_id) and reports it on the same
// send-result queue. agent_runner maps wa_message_id → messages.status.
export interface MessageStatusEnvelope {
  tenant_id: string;
  wa_message_id: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
}

// The send-result queue now carries either an id assignment or a status
// update; the Python consumer distinguishes by the presence of `status`.
export type SendResultQueueEnvelope = SendResultEnvelope | MessageStatusEnvelope;

// Matches the {tenant_id, event, payload} shape agent_runner and api
// already publish onto notif-queue (SPEC.md sections 10/13) - the
// worker publishing here too (qr_code_ready, SPEC.md section 15 Phase
// 4) reuses the same fan-out notifier already does, no separate path.
export interface NotifEventEnvelope {
  tenant_id: string;
  event: string;
  payload: Record<string, unknown>;
}

export interface QueueClient {
  publishInbound(message: InboundQueueEnvelope): Promise<void>;
  consumeOutbound(handler: (message: OutboundEnvelope) => Promise<void>): Promise<void>;
  // Carries either an id assignment (a fresh send) or a delivery-status
  // update - both ride the same send-result queue.
  publishSendResult(result: SendResultQueueEnvelope): Promise<void>;
  publishNotifEvent(event: NotifEventEnvelope): Promise<void>;
}

export class SqsQueueClient implements QueueClient {
  constructor(
    private readonly client: SqsLike,
    private readonly inboundQueueUrl: string,
    private readonly outboundQueueUrl: string,
    private readonly sendResultQueueUrl: string,
    private readonly notifQueueUrl: string,
  ) {}

  async publishInbound(message: InboundQueueEnvelope): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.inboundQueueUrl,
        MessageBody: JSON.stringify(message),
      }),
    );
  }

  async consumeOutbound(handler: (message: OutboundEnvelope) => Promise<void>): Promise<void> {
    const response = await this.client.send(
      new ReceiveMessageCommand({
        QueueUrl: this.outboundQueueUrl,
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: 20,
      }),
    );
    for (const record of response.Messages ?? []) {
      const body = JSON.parse(record.Body ?? '{}') as OutboundEnvelope;
      await handler(body);
      if (record.ReceiptHandle) {
        await this.client.send(
          new DeleteMessageCommand({ QueueUrl: this.outboundQueueUrl, ReceiptHandle: record.ReceiptHandle }),
        );
      }
    }
  }

  async publishSendResult(result: SendResultQueueEnvelope): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.sendResultQueueUrl,
        MessageBody: JSON.stringify(result),
      }),
    );
  }

  async publishNotifEvent(event: NotifEventEnvelope): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.notifQueueUrl,
        MessageBody: JSON.stringify(event),
      }),
    );
  }
}
