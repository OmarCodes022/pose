/**
 * Baileys worker entrypoint (SPEC.md section 9, section 11.1). The
 * composition root: wires session persistence, the real transport,
 * human-like dispatch, and SQS into one running worker for a tenant's
 * WhatsApp session. main() itself is not started automatically on
 * import (see the RUN_BAILEYS_WORKER guard at the bottom) and is not
 * unit tested - it only constructs real clients and an infinite
 * consume loop. The three make*Handler functions it wires together
 * are the testable core, exercised with fakes in index.test.ts.
 */
import { S3Client } from '@aws-sdk/client-s3';
import { KMSClient } from '@aws-sdk/client-kms';
import { SQSClient } from '@aws-sdk/client-sqs';
import { initAuthCreds } from '@whiskeysockets/baileys';
import { Pool } from 'pg';

import { BaileysTransport, createBaileysMediaDownloader, createBaileysSocketFactory, type BaileysAuthState } from './baileys-transport.js';
import { dispatchWithPacing, type DispatchOptions } from './dispatch.js';
import { PgConversationDirectory } from './directory.js';
import { S3MediaStore } from './media-store.js';
import { SqsQueueClient, type InboundEnvelope, type NotifEventEnvelope, type OutboundEnvelope, type SendResultEnvelope } from './queue.js';
import { AwsKmsClient, EncryptedPgSessionRepository, type SessionStatus } from './session-store.js';
import type { ConnectionEvent, ConnectionState, InboundMessage, OutboundMessage, QrCodeEvent } from './transport.js';

export function makeInboundForwarder(
  publishInbound: (message: InboundEnvelope) => Promise<void>,
): (message: InboundMessage) => Promise<void> {
  return async (message) => {
    // Reactions are not classified by BaileysTransport today (SPEC.md
    // section 9.6 leaves them for later) - the branch exists so this
    // stays correct the day that changes, rather than silently
    // mis-forwarding a reaction as some other kind.
    if (message.kind === 'reaction') return;
    await publishInbound({
      tenantId: message.tenantId,
      fromPhoneNumber: message.fromPhoneNumber,
      waMessageId: message.waMessageId,
      kind: message.kind,
      content: message.text ?? '',
      mediaS3Key: message.mediaS3Key,
      sentAt: message.sentAt,
    });
  };
}

// SPEC.md section 9.4 ban handling: "Immediate provider notification +
// ops alert" the moment a session disconnects or gets banned -
// session_disconnected already had push copy registered in
// notifier/push.py, just nothing ever published it. Reuses the same
// notif-queue every other live/push event already goes through.
export function makeConnectionStatusHandler(
  updateStatus: (tenantId: string, status: SessionStatus) => Promise<void>,
  publishNotifEvent: (event: NotifEventEnvelope) => Promise<void>,
  tenantId: string,
): (event: ConnectionEvent) => Promise<void> {
  return async (event) => {
    const status = toSessionStatus(event.state);
    await updateStatus(tenantId, status);
    if (status === 'disconnected' || status === 'banned') {
      await publishNotifEvent({ tenant_id: tenantId, event: 'session_disconnected', payload: { status } });
    }
  };
}

// SPEC.md section 15 Phase 4 QR onboarding: records the code so a
// polling app fetch can see it, and publishes qr_code_ready so a
// connected client gets it live over the same WebSocket pipeline
// section 10 already built - no separate delivery path needed.
export function makeQrCodeHandler(
  updateQrCode: (tenantId: string, qrCode: string) => Promise<void>,
  publishNotifEvent: (event: NotifEventEnvelope) => Promise<void>,
  tenantId: string,
): (event: QrCodeEvent) => Promise<void> {
  return async (event) => {
    await updateQrCode(tenantId, event.qrCode);
    await publishNotifEvent({ tenant_id: tenantId, event: 'qr_code_ready', payload: { qr_code: event.qrCode } });
  };
}

// The one-device alternative to QR linking (SPEC.md section 15 Phase
// 4 revisited): WhatsApp's own "link with phone number" flow returns
// a short code the provider types directly into WhatsApp, so
// onboarding does not need a second screen the way scanning a QR
// does. Not an event listener like makeQrCodeHandler above -
// requestPairingCode is a direct call that returns the code, so
// main() invokes this handler itself with the result rather than
// registering it against the transport.
export function makePairingCodeHandler(
  updatePairingCode: (tenantId: string, pairingCode: string) => Promise<void>,
  publishNotifEvent: (event: NotifEventEnvelope) => Promise<void>,
  tenantId: string,
): (pairingCode: string) => Promise<void> {
  return async (pairingCode) => {
    await updatePairingCode(tenantId, pairingCode);
    await publishNotifEvent({ tenant_id: tenantId, event: 'pairing_code_ready', payload: { pairing_code: pairingCode } });
  };
}

export function makeOutboundDispatchHandler(
  sendTyping: (tenantId: string, conversationId: string) => Promise<void>,
  sendMessage: (message: OutboundMessage) => Promise<{ waMessageId: string }>,
  editMessage: (tenantId: string, conversationId: string, waMessageId: string, newText: string) => Promise<void>,
  deleteMessage: (tenantId: string, conversationId: string, waMessageId: string) => Promise<void>,
  publishSendResult: (result: SendResultEnvelope) => Promise<void>,
  dispatchOptions: DispatchOptions = {},
): (envelope: OutboundEnvelope) => Promise<void> {
  return async (envelope) => {
    if (envelope.action === 'edit') {
      await editMessage(envelope.tenant_id, envelope.conversation_id, envelope.wa_message_id, envelope.text);
      return;
    }
    if (envelope.action === 'delete') {
      await deleteMessage(envelope.tenant_id, envelope.conversation_id, envelope.wa_message_id);
      return;
    }
    await dispatchWithPacing(
      envelope.text,
      {
        sendTyping: () => sendTyping(envelope.tenant_id, envelope.conversation_id),
        send: async () => {
          const result = await sendMessage({
            tenantId: envelope.tenant_id,
            conversationId: envelope.conversation_id,
            kind: envelope.kind,
            text: envelope.text,
            mediaS3Key: envelope.media_s3_key,
          });
          await publishSendResult({
            tenant_id: envelope.tenant_id,
            message_id: envelope.message_id,
            wa_message_id: result.waMessageId,
          });
        },
      },
      dispatchOptions,
    );
  };
}

function toSessionStatus(state: ConnectionState): SessionStatus {
  return state; // ConnectionState and SessionStatus share the same values by design
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing required env var: ${name}`);
  return value;
}

async function main(): Promise<void> {
  const tenantId = requireEnv('TENANT_ID');
  const databaseUrl = requireEnv('DATABASE_URL');
  const kmsKeyId = requireEnv('KMS_KEY_ID');
  const inboundQueueUrl = requireEnv('INBOUND_QUEUE_URL');
  const outboundQueueUrl = requireEnv('OUTBOUND_QUEUE_URL');
  const sendResultQueueUrl = requireEnv('SEND_RESULT_QUEUE_URL');
  const notifQueueUrl = requireEnv('NOTIF_QUEUE_URL');
  const mediaBucketName = requireEnv('MEDIA_BUCKET_NAME');
  // Optional: set only when the provider chose "link with phone
  // number" over scanning a QR (api's wa-session/link, section 15
  // Phase 4 revisited). Absent means the existing QR flow, unchanged.
  const pairingPhoneNumber = process.env.PAIRING_PHONE_NUMBER;

  // node-postgres does not negotiate TLS on its own the way psycopg
  // does - RDS rejects unencrypted connections outright ("no pg_hba.conf
  // entry ... no encryption"), confirmed by hand the first time this
  // worker tried to connect to a real RDS instance. rejectUnauthorized:
  // false skips verifying RDS's CA chain rather than bundling Amazon's
  // RDS CA bundle - acceptable for a pilot-stage deploy inside a
  // private VPC, revisit if that posture ever needs to tighten.
  const pool = new Pool({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
  // Session rows are the one table this worker touches directly (RLS,
  // SPEC.md section 8.2); every other tenant-scoped table it reaches
  // through goes via agent-runner on the other side of the queues -
  // including recording a wa_message_id, via the send-result queue.
  await pool.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);

  const kms = new AwsKmsClient(new KMSClient({}), kmsKeyId);
  const sessions = new EncryptedPgSessionRepository(pool, kms);
  const directory = new PgConversationDirectory(pool);
  const queue = new SqsQueueClient(new SQSClient({}), inboundQueueUrl, outboundQueueUrl, sendResultQueueUrl, notifQueueUrl);
  const mediaStore = new S3MediaStore(new S3Client({}), mediaBucketName);

  const existingAuthState = (await sessions.load(tenantId)) as BaileysAuthState | null;
  const authState: BaileysAuthState = existingAuthState ?? { creds: initAuthCreds(), keys: {} };

  const transport = new BaileysTransport(
    tenantId,
    authState,
    createBaileysSocketFactory(),
    directory,
    mediaStore,
    createBaileysMediaDownloader(),
    async (state) => {
      await sessions.save(tenantId, state, 'linked');
    },
  );

  transport.onInboundMessage(makeInboundForwarder((message) => queue.publishInbound(message)));
  transport.onConnectionEvent(
    makeConnectionStatusHandler((t, status) => sessions.updateStatus(t, status), (event) => queue.publishNotifEvent(event), tenantId),
  );
  transport.onQrCode(
    makeQrCodeHandler((t, qr) => sessions.updateQrCode(t, qr), (event) => queue.publishNotifEvent(event), tenantId),
  );

  // Only valid against a fresh, unregistered auth state (Baileys'
  // own precondition) - the same state initAuthCreds() just built two
  // lines up when there was no existing session, exactly the case a
  // provider requesting phone-number linking is in.
  if (pairingPhoneNumber && !authState.creds.registered) {
    const handlePairingCode = makePairingCodeHandler(
      (t, code) => sessions.updatePairingCode(t, code),
      (event) => queue.publishNotifEvent(event),
      tenantId,
    );
    const pairingCode = await transport.requestPairingCode(pairingPhoneNumber);
    await handlePairingCode(pairingCode);
  }

  const handleOutbound = makeOutboundDispatchHandler(
    (t, c) => transport.sendTyping(t, c),
    (message) => transport.sendMessage(message),
    (t, c, waMessageId, newText) => transport.editMessage(t, c, waMessageId, newText),
    (t, c, waMessageId) => transport.deleteMessage(t, c, waMessageId),
    (result) => queue.publishSendResult(result),
  );
  // eslint-disable-next-line no-constant-condition
  while (true) {
    await queue.consumeOutbound(handleOutbound);
  }
}

if (process.env.RUN_BAILEYS_WORKER === 'true') {
  main().catch((error: unknown) => {
    console.error('baileys-worker fatal error', error);
    process.exitCode = 1;
  });
}
