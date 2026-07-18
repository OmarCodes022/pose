/**
 * SQS wiring behind a small interface (SPEC.md section 11.1/11.3), so
 * worker logic is testable with an in-memory fake. publishInbound
 * feeds inbound-queue (keyed by phone number - see InboundEnvelope);
 * consumeOutbound drains outbound-queue (FIFO, group id =
 * conversationId) - the Baileys worker is the consumer on that side,
 * agent-runner is the producer.
 */
import { DeleteMessageCommand, ReceiveMessageCommand, SendMessageCommand } from '@aws-sdk/client-sqs';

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
  content: string;
  sentAt: string;
}

export interface OutboundEnvelope {
  tenantId: string;
  conversationId: string;
  text: string;
}

export interface QueueClient {
  publishInbound(message: InboundEnvelope): Promise<void>;
  consumeOutbound(handler: (message: OutboundEnvelope) => Promise<void>): Promise<void>;
}

export class SqsQueueClient implements QueueClient {
  constructor(
    private readonly client: SqsLike,
    private readonly inboundQueueUrl: string,
    private readonly outboundQueueUrl: string,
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
}
