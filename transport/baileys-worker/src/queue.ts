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
 * OutboundEnvelope's fields are snake_case, matching the real JSON the
 * Python producers (agent_runner, api) actually send via json.dumps() -
 * unlike InboundEnvelope, which stays camelCase for now (a separate,
 * already-documented pre-existing mismatch, out of scope here).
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
  tenantId: string;
  // Baileys only ever gives us a phone number, never a conversationId -
  // resolving/creating the conversation for a phone number is
  // agent-runner's job on the other side of the queue, and is not yet
  // implemented there this pass (SPEC.md section 15 Phase 1 assumes a
  // single hardcoded tenant/conversation to prove the loop end to end).
  fromPhoneNumber: string;
  waMessageId: string;
  kind: MessageKind;
  content: string;
  mediaS3Key?: string;
  sentAt: string;
}

export interface SendOutboundEnvelope {
  action: 'send';
  tenant_id: string;
  conversation_id: string;
  message_id: string;
  kind: MessageKind;
  text: string;
  media_s3_key?: string;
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

export type OutboundEnvelope = SendOutboundEnvelope | EditOutboundEnvelope | DeleteOutboundEnvelope;

export interface SendResultEnvelope {
  tenant_id: string;
  message_id: string;
  wa_message_id: string;
}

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
  publishInbound(message: InboundEnvelope): Promise<void>;
  consumeOutbound(handler: (message: OutboundEnvelope) => Promise<void>): Promise<void>;
  publishSendResult(result: SendResultEnvelope): Promise<void>;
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

  async publishInbound(message: InboundEnvelope): Promise<void> {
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

  async publishSendResult(result: SendResultEnvelope): Promise<void> {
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
