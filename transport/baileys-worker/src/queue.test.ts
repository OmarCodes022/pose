import { describe, expect, it } from 'vitest';
import { SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand } from '@aws-sdk/client-sqs';
import { SqsQueueClient, type OutboundEnvelope, type SqsLike } from './queue.js';

class FakeSqs implements SqsLike {
  sentCommands: unknown[] = [];
  private receiveResponses: any[];

  constructor(receiveResponses: any[] = []) {
    this.receiveResponses = receiveResponses;
  }

  async send(command: unknown): Promise<any> {
    this.sentCommands.push(command);
    if (command instanceof ReceiveMessageCommand) {
      return this.receiveResponses.shift() ?? { Messages: [] };
    }
    return {};
  }
}

describe('SqsQueueClient.publishInbound', () => {
  it('sends the envelope as json to the inbound queue', async () => {
    const fake = new FakeSqs();
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');
    await client.publishInbound({
      tenant_id: 't1',
      from_phone_number: '+33600000001',
      wa_message_id: 'wa1',
      kind: 'text',
      content: 'salut',
      sent_at: '2026-01-01T00:00:00Z',
    });

    expect(fake.sentCommands).toHaveLength(1);
    const command = fake.sentCommands[0] as SendMessageCommand;
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command.input.QueueUrl).toBe('inbound-url');
    expect(JSON.parse(command.input.MessageBody as string)).toEqual({
      tenant_id: 't1',
      from_phone_number: '+33600000001',
      wa_message_id: 'wa1',
      kind: 'text',
      content: 'salut',
      sent_at: '2026-01-01T00:00:00Z',
    });
  });

  it('includes mediaS3Key when publishing a media message', async () => {
    const fake = new FakeSqs();
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');
    await client.publishInbound({
      tenant_id: 't1',
      from_phone_number: '+33600000001',
      wa_message_id: 'wa1',
      kind: 'image',
      content: '',
      media_s3_key: 'tenants/t1/inbound/wa1',
      sent_at: '2026-01-01T00:00:00Z',
    });

    const command = fake.sentCommands[0] as SendMessageCommand;
    expect(JSON.parse(command.input.MessageBody as string)).toMatchObject({
      kind: 'image',
      media_s3_key: 'tenants/t1/inbound/wa1',
    });
  });
});

describe('SqsQueueClient.consumeOutbound', () => {
  it('invokes the handler for each received message and deletes it afterward', async () => {
    const envelope: OutboundEnvelope = {
      action: 'send',
      tenant_id: 't1',
      conversation_id: 'c1',
      message_id: 'm1',
      kind: 'text',
      text: 'bonjour',
    };
    const fake = new FakeSqs([
      {
        Messages: [{ Body: JSON.stringify(envelope), ReceiptHandle: 'rh-1' }],
      },
    ]);
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');

    const handled: OutboundEnvelope[] = [];
    await client.consumeOutbound(async (message) => {
      handled.push(message);
    });

    expect(handled).toEqual([envelope]);
    const deleteCommand = fake.sentCommands.find((c) => c instanceof DeleteMessageCommand) as DeleteMessageCommand;
    expect(deleteCommand.input.ReceiptHandle).toBe('rh-1');
    expect(deleteCommand.input.QueueUrl).toBe('outbound-url');
  });

  it('does nothing when there are no messages to receive', async () => {
    const fake = new FakeSqs([{ Messages: [] }]);
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');

    const handled: OutboundEnvelope[] = [];
    await client.consumeOutbound(async (message) => {
      handled.push(message);
    });

    expect(handled).toEqual([]);
  });
});

describe('SqsQueueClient.publishSendResult', () => {
  it('sends the result as json to the send-result queue', async () => {
    const fake = new FakeSqs();
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');
    await client.publishSendResult({ tenant_id: 't1', message_id: 'm1', wa_message_id: 'wa1' });

    expect(fake.sentCommands).toHaveLength(1);
    const command = fake.sentCommands[0] as SendMessageCommand;
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command.input.QueueUrl).toBe('send-result-url');
    expect(JSON.parse(command.input.MessageBody as string)).toEqual({
      tenant_id: 't1',
      message_id: 'm1',
      wa_message_id: 'wa1',
    });
  });
});

describe('SqsQueueClient.publishNotifEvent', () => {
  it('sends the event as json to the notif queue', async () => {
    const fake = new FakeSqs();
    const client = new SqsQueueClient(fake, 'inbound-url', 'outbound-url', 'send-result-url', 'notif-url');
    await client.publishNotifEvent({ tenant_id: 't1', event: 'qr_code_ready', payload: { qr_code: 'raw-qr-string' } });

    expect(fake.sentCommands).toHaveLength(1);
    const command = fake.sentCommands[0] as SendMessageCommand;
    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command.input.QueueUrl).toBe('notif-url');
    expect(JSON.parse(command.input.MessageBody as string)).toEqual({
      tenant_id: 't1',
      event: 'qr_code_ready',
      payload: { qr_code: 'raw-qr-string' },
    });
  });
});
