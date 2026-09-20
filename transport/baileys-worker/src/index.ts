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

import {
  BaileysTransport,
  createBaileysMediaDownloader,
  createBaileysSocketFactory,
  fetchWaVersion,
  type BaileysAuthState,
} from './baileys-transport.js';
import { dispatchWithPacing, type DispatchOptions } from './dispatch.js';
import { createLogger, type Logger } from './log.js';
import { PgConversationDirectory } from './directory.js';
import { S3MediaStore } from './media-store.js';
import {
  SqsQueueClient,
  type InboundEnvelope,
  type MessageStatusEnvelope,
  type NotifEventEnvelope,
  type OutboundEnvelope,
  type ReadSyncEnvelope,
  type SendResultEnvelope,
} from './queue.js';
import { AwsKmsClient, EncryptedPgSessionRepository, type SessionStatus } from './session-store.js';
import type {
  ConnectionEvent,
  ConnectionState,
  ConversationReadEvent,
  ForwardContent,
  InboundMessage,
  MessageStatusUpdate,
  MissedCallEvent,
  OutboundMessage,
  QrCodeEvent,
} from './transport.js';

export function makeInboundForwarder(
  publishInbound: (message: InboundEnvelope) => Promise<void>,
): (message: InboundMessage) => Promise<void> {
  return async (message) => {
    // Reactions ride the same inbound queue (kind='reaction'): wa_message_id
    // is the TARGET being reacted to, content is the emoji ('' = removed),
    // and reaction_wa_message_id is the reaction's own id (for
    // message_reactions.wa_message_id). Everything else stays snake_case.
    await publishInbound({
      tenant_id: message.tenantId,
      from_phone_number: message.fromPhoneNumber,
      wa_message_id: message.waMessageId,
      kind: message.kind,
      content: message.text ?? '',
      media_s3_key: message.mediaS3Key,
      // Inbox media preview (issue #10): voice-note duration + document name.
      media_duration_sec: message.mediaDurationSec,
      media_filename: message.mediaFilename,
      // Contact identity for the posé avatar + name: push name, the owner's
      // saved contact name, and the profile-photo URL (all customer-only).
      push_name: message.pushName,
      contact_name: message.contactName,
      photo_url: message.photoUrl,
      reaction_wa_message_id: message.reactionWaMessageId,
      // A customer reply carries the quoted message's wa id (contextInfo
      // stanzaId); forwarded so agent_runner records quoted_wa_message_id.
      quoted_wa_message_id: message.quotedWaMessageId,
      // Owner-sent (key.fromMe) normal messages ride the same inbound queue,
      // flagged so agent_runner records author='provider' and skips the AI.
      // Only set when true, so ordinary customer envelopes are unchanged.
      from_me: message.fromMe ? true : undefined,
      sent_at: message.sentAt,
    });
  };
}

// B1 delivery status: the worker learns ✓/✓✓ from Baileys `messages.update`
// (via transport.onMessageStatusUpdate, already mapped to our status) and
// reports it on the send-result queue keyed by wa_message_id. agent_runner
// maps that back to messages.status.
export function makeMessageStatusHandler(
  publishMessageStatus: (status: MessageStatusEnvelope) => Promise<void>,
  tenantId: string,
): (update: MessageStatusUpdate) => Promise<void> {
  return async (update) => {
    await publishMessageStatus({ tenant_id: tenantId, wa_message_id: update.waMessageId, status: update.status });
  };
}

// B1 missed calls: an unanswered/declined inbound call becomes a kind='system'
// inbound row so agent_runner can render a missed-call card. Reuses the
// inbound queue (the same path real messages take) rather than a bespoke one;
// the call id doubles as the wa_message_id so a redelivered call event
// dedupes to one row. content is a stable 'missed_call' marker.
export function makeMissedCallHandler(
  publishInbound: (message: InboundEnvelope) => Promise<void>,
  tenantId: string,
): (event: MissedCallEvent) => Promise<void> {
  return async (event) => {
    await publishInbound({
      tenant_id: tenantId,
      from_phone_number: event.fromPhoneNumber,
      wa_message_id: event.callId,
      kind: 'system',
      content: 'missed_call',
      sent_at: event.at,
    });
  };
}

// Phone -> app read sync: the provider read a chat on their OWN WhatsApp (the
// transport already resolved the jid to a known conversation). Publish a
// type='read_sync' marker onto the same inbound queue so agent_runner zeroes
// that conversation's unread state. The publish is idempotent by nature - the
// backend clear of an already-read conversation is a no-op - so a redelivered
// chats.update costs nothing. No read receipt goes back: the phone read it.
export function makeReadSyncForwarder(
  publishReadSync: (envelope: ReadSyncEnvelope) => Promise<void>,
  tenantId: string,
): (event: ConversationReadEvent) => Promise<void> {
  return async (event) => {
    await publishReadSync({ type: 'read_sync', tenant_id: tenantId, conversation_id: event.conversationId });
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
  reactToMessage: (
    tenantId: string,
    conversationId: string,
    waMessageId: string,
    emoji: string,
    targetFromMe: boolean,
  ) => Promise<{ waMessageId: string }>,
  forwardMessage: (toPhoneNumber: string, content: ForwardContent) => Promise<{ waMessageId: string }>,
  markMessagesRead: (tenantId: string, conversationId: string, waMessageIds: string[]) => Promise<void>,
  publishSendResult: (result: SendResultEnvelope) => Promise<void>,
  dispatchOptions: DispatchOptions = {},
): (envelope: OutboundEnvelope) => Promise<void> {
  return async (envelope) => {
    if (envelope.action === 'read') {
      // A read receipt is not a message send: no dispatch pacing and no
      // publishSendResult (there is no messages row of our own here - these
      // are the customer's inbound ids we are acknowledging).
      await markMessagesRead(envelope.tenant_id, envelope.conversation_id, envelope.wa_message_ids);
      return;
    }
    if (envelope.action === 'edit') {
      await editMessage(envelope.tenant_id, envelope.conversation_id, envelope.wa_message_id, envelope.text);
      return;
    }
    if (envelope.action === 'delete') {
      await deleteMessage(envelope.tenant_id, envelope.conversation_id, envelope.wa_message_id);
      return;
    }
    if (envelope.action === 'react') {
      // No dispatch pacing (a reaction is not a typed-out message) and
      // deliberately no publishSendResult: SendResultEnvelope maps
      // message_id -> messages.wa_message_id, but here message_id is the
      // TARGET message, so publishing would clobber the target's wa id. The
      // reaction's own wa id belongs in message_reactions.wa_message_id,
      // which needs a dedicated send-result variant owned by agent S.
      await reactToMessage(
        envelope.tenant_id,
        envelope.conversation_id,
        envelope.wa_message_id,
        envelope.emoji,
        envelope.target_from_me ?? false,
      );
      return;
    }
    if (envelope.action === 'forward') {
      // Also no publishSendResult: envelope.message_id is the SOURCE
      // message, and the forwarded copy is a fresh WhatsApp message with no
      // messages row of its own on this side.
      await forwardMessage(envelope.to_phone_number, {
        kind: envelope.kind,
        text: envelope.text,
        mediaS3Key: envelope.media_s3_key,
        latitude: envelope.latitude,
        longitude: envelope.longitude,
      });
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
            latitude: envelope.latitude,
            longitude: envelope.longitude,
            quotedWaMessageId: envelope.quoted_wa_message_id,
            quotedFromMe: envelope.quoted_from_me,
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

// Baileys never reconnects itself: its own socket.js end() function
// tears the connection down, emits exactly one final connection.update
// with connection: 'close', then destroys its event emitter - the
// caller is expected to notice and open a fresh socket. Confirmed by
// hand against a real WhatsApp account: without this, a single
// "Connection Terminated" network blip left the worker's DB status
// stuck at whatever it was (often still 'linked') with the process
// otherwise alive and looping, but nothing actually listening on the
// WhatsApp side ever again. 'banned' means Baileys itself logged the
// session out (its own 401 signal) - re-linking needs a brand new QR
// or pairing code, not a reconnect of the same auth state.
export function shouldReconnect(state: ConnectionState): boolean {
  return state === 'disconnected';
}

export type DisconnectAction = 'stop-logged-out' | 'reconnect-resume' | 'reconnect-fresh';

// Decides what to do when a connection ends, given whether the device
// had actually linked during this session (an 'open'/'linked' event, or
// creds already registered).
//
// The bug this fixes: a pairing/QR code that expires UNUSED ends the
// connection, and on the automatic reconnect Baileys - because
// requestPairingCode already wrote half-registration data into creds -
// attempts a "passive login" with those stale creds. WhatsApp correctly
// rejects resuming a dead provisional session with a 401, which our old
// code mislabeled as a permanent ban (wipe creds, stop). That 401 is
// NOT a real ban: no device was ever linked. Reproduced identically on
// two different numbers - it was never number-flagging, always this.
//
// - 'stop-logged-out': a 401 AFTER a real link = a genuine logout of a
//   linked device. Wipe creds and stop; re-linking is a new action.
// - 'reconnect-resume': a linked session merely blipped. Reconnect and
//   reload persisted creds to resume the real session.
// - 'reconnect-fresh': never linked (code expired pre-link). Reconnect
//   but from a clean auth state, so the retry does a fresh registration
//   and mints a new code instead of a doomed passive login.
// Baileys' DisconnectReason.restartRequired. Emitted the instant a
// pair/QR link SUCCEEDS: WhatsApp registers the device, then asks the
// socket to restart so it can reconnect as the now-linked session.
export const DISCONNECT_RESTART_REQUIRED = 515;

export function classifyDisconnect(outcome: ConnectionState, wasLinked: boolean, restartRequired = false): DisconnectAction {
  // A restartRequired (515) close means pairing/registration just
  // succeeded - the creds are now valid and the only correct move is to
  // reconnect and RESUME them. This close arrives before any 'open' event,
  // and because Baileys' buffered creds.update can flush after it,
  // `wasLinked` may still read false at this point - so the decision must
  // ride on the status code, never fall through to 'reconnect-fresh'.
  // Falling through wipes the credentials the user just paired, and
  // WhatsApp then reports "couldn't link device" on their phone.
  if (restartRequired) return 'reconnect-resume';
  if (outcome === 'banned' && wasLinked) return 'stop-logged-out';
  if (wasLinked) return 'reconnect-resume';
  return 'reconnect-fresh';
}

const RECONNECT_BASE_DELAY_MS = 3000;
const RECONNECT_MAX_DELAY_MS = 60_000;
// Liveness beat interval. Must stay well under the supervisor's staleness
// threshold (worker_supervisor.HEARTBEAT_STALE_SECONDS) so a few dropped
// beats - a slow query, a brief DB blip - never look like a dead worker.
export const HEARTBEAT_INTERVAL_MS = 60_000;
// After this many consecutive reconnects that never re-open the socket,
// stop trying. A session that will not come back on its own (revoked
// device, dead network) should not reconnect forever - that burns the
// task and, worse, hammers WhatsApp in a way that can get the number
// flagged. The status is left 'disconnected' and the provider was
// already notified (session_disconnected), so a fresh re-link is the
// recovery path. A blip on an established session resets the counter,
// so this only bites genuinely-stuck sessions.
export const MAX_RECONNECT_ATTEMPTS = 8;

// Whether to permanently stop reconnecting. A REGISTERED session (a device
// that has actually linked) never gives up: it must stay available, so it
// reconnects forever with capped backoff through any WA outage or protocol
// blip, and only a genuine WhatsApp logout (401 -> stop-logged-out) ends
// it. The attempt cap bites ONLY a never-linked session - a pairing code
// that expired with no human completing it, where retrying is pointless.
export function shouldGiveUp(registered: boolean, reconnectAttempts: number): boolean {
  return !registered && reconnectAttempts >= MAX_RECONNECT_ATTEMPTS;
}

// Exponential backoff with full jitter, capped. attempt is 0-based.
// Jitter spreads retries so many workers recovering from the same
// outage do not reconnect in lockstep.
export function computeBackoffMs(
  attempt: number,
  random: () => number = Math.random,
  baseMs = RECONNECT_BASE_DELAY_MS,
  capMs = RECONNECT_MAX_DELAY_MS,
): number {
  const exp = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.round(exp / 2 + random() * (exp / 2));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// This task's own ECS task ARN, from the task metadata endpoint Fargate
// injects (ECS_CONTAINER_METADATA_URI_V4). It keys the session-write
// fence in EncryptedPgSessionRepository: only the task recorded in
// wa_sessions.worker_task_id may write the row, so a superseded-but-
// still-running worker (or an untracked ghost task) can no longer
// resurrect wiped creds or thrash the status. WORKER_TASK_ARN is a
// local/test override; outside ECS with no override the fence is off,
// preserving the historical single-process behaviour.
export async function fetchOwnTaskArn(
  log: { warn: (msg: string, fields?: Record<string, unknown>) => void },
  fetchImpl: typeof fetch = fetch,
  metadataUri: string | undefined = process.env.ECS_CONTAINER_METADATA_URI_V4,
): Promise<string | undefined> {
  if (!metadataUri) return process.env.WORKER_TASK_ARN || undefined;
  try {
    const response = await fetchImpl(`${metadataUri}/task`);
    const body = (await response.json()) as { TaskARN?: string };
    if (body.TaskARN) return body.TaskARN;
    log.warn('ECS task metadata carried no TaskARN; session writes are unfenced');
    return undefined;
  } catch (error) {
    log.warn('could not fetch ECS task metadata; session writes are unfenced', { error });
    return undefined;
  }
}

async function main(log: Logger): Promise<void> {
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

  log = log.child({ tenant_id: tenantId });
  const ownTaskArn = await fetchOwnTaskArn(log);
  log.info('worker starting', { mode: pairingPhoneNumber ? 'pairing-code' : 'qr', task_arn: ownTaskArn });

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
  const sessions = new EncryptedPgSessionRepository(pool, kms, ownTaskArn);
  const directory = new PgConversationDirectory(pool);

  // A fenced-out session write means wa_sessions no longer records this
  // task as the tenant's worker: a newer link, or a disconnect, has
  // superseded this process while ECS's StopTask is still in flight (or
  // never came, for an untracked task). Continuing would only fight the
  // successor over the same WhatsApp account, so exit immediately - the
  // supervisor skips superseded tasks, and the successor owns the row.
  const exitIfSuperseded = (accepted: boolean, context: string): void => {
    if (accepted) return;
    log.warn('superseded: wa_sessions row is owned by another task; exiting', { context });
    process.exit(0);
  };
  // Liveness beat. Everything else here writes only on a state change, so
  // a healthy but quiet session and a wedged one look identical in the row
  // (both simply stop updating). Beating on a timer separates them: the
  // supervisor treats a session whose last_seen_at has gone stale as dead
  // and relaunches it. Fenced like every other write, so a superseded task
  // cannot keep a dead session looking alive - and its own failed beat is
  // what retires it when no other write ever comes.
  const heartbeat = setInterval(() => {
    void sessions
      .touch(tenantId)
      .then((accepted) => exitIfSuperseded(accepted, 'heartbeat'))
      .catch((error: unknown) => log.warn('heartbeat failed', { error: String(error) }));
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  const queue = new SqsQueueClient(new SQSClient({}), inboundQueueUrl, outboundQueueUrl, sendResultQueueUrl, notifQueueUrl);
  const mediaStore = new S3MediaStore(new S3Client({}), mediaBucketName);

  // Reassigned on every reconnect so the outbound dispatch loop below
  // always sends through whichever socket is currently live, rather
  // than a stale one captured at startup.
  let transport: BaileysTransport | undefined;

  const handleOutbound = makeOutboundDispatchHandler(
    (t, c) => transport!.sendTyping(t, c),
    (message) => transport!.sendMessage(message),
    (t, c, waMessageId, newText) => transport!.editMessage(t, c, waMessageId, newText),
    (t, c, waMessageId) => transport!.deleteMessage(t, c, waMessageId),
    (t, c, waMessageId, emoji, targetFromMe) => transport!.reactToMessage(t, c, waMessageId, emoji, targetFromMe),
    (toPhoneNumber, content) => transport!.forwardMessage(toPhoneNumber, content),
    (t, c, waMessageIds) => transport!.markMessagesRead(t, c, waMessageIds),
    (result) => queue.publishSendResult(result),
  );

  // Runs independently of the connect/reconnect loop below: outbound
  // sends just wait for a transport to exist, so a mid-reconnect gap
  // delays delivery instead of dropping the queue message.
  void (async () => {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (!transport) {
        await new Promise<void>((resolve) => setTimeout(resolve, 250));
        continue;
      }
      try {
        await queue.consumeOutbound(handleOutbound);
      } catch (error) {
        // Any single failure - a transient SQS/DB blip, a malformed
        // queue body, or a reconnect that nulled `transport` mid-send -
        // must not kill this pump for the life of the process, or the
        // worker goes quiet-but-alive again. Log and keep polling; SQS's
        // visibility timeout redelivers whatever failed after receipt.
        log.error('outbound dispatch loop error (continuing)', { error });
        await sleep(500);
      }
    }
  })();

  let authState: BaileysAuthState = (await sessions.load(tenantId)) as BaileysAuthState | null ?? { creds: initAuthCreds(), keys: {} };

  // The live WhatsApp Web protocol version, resolved once at startup.
  // Without it Baileys uses the version frozen into the build and Meta
  // rejects the handshake with 405 as soon as it bumps the protocol.
  const waVersion = await fetchWaVersion(log);

  // Persists status + publishes session_disconnected pushes. Called for
  // 'linked'/'connecting' as they happen, but for closes ONLY once the
  // outcome is TERMINAL (give-up below): a close the loop is about to
  // retry is not a state the provider can act on, and persisting it was
  // exactly what let a transient blip mid-pairing flip the row to
  // 'disconnected', freeze the app's poll on a dead screen, and spam a
  // push per reconnect cycle.
  const connectionStatus = makeConnectionStatusHandler(
    async (t, status) => {
      exitIfSuperseded(await sessions.updateStatus(t, status), 'persist status');
    },
    (notifEvent) => queue.publishNotifEvent(notifEvent),
    tenantId,
  );

  let reconnectAttempts = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    // Reset each cycle: did this connection ever actually open? A blip
    // on a healthy, established session resets the backoff counter,
    // while a session that never opens (pairing rejected, dead network)
    // lets the counter climb toward MAX_RECONNECT_ATTEMPTS.
    let everOpened = false;
    const connectionOutcome = await new Promise<{ state: ConnectionState; statusCode?: number }>((resolveConnection) => {
      transport = new BaileysTransport(
        tenantId,
        authState,
        createBaileysSocketFactory(undefined, waVersion),
        directory,
        mediaStore,
        createBaileysMediaDownloader(),
        // Persist credentials only - never force status here. Status is
        // driven solely by connection events below, so a creds.update
        // during pairing no longer prematurely flips the session to
        // 'linked' and hides the pairing code from the provider. A
        // fenced-out save means another task took the row: stop running.
        async (state) => {
          exitIfSuperseded(await sessions.saveAuthState(tenantId, state), 'persist auth state');
        },
        (context, error) => log.error(`transport callback failed: ${context}`, { error }),
        // Non-error observability (reaction sends/removals land here) so the
        // exact react key + outcome is visible in CloudWatch for a session.
        log,
      );

      transport.onInboundMessage(makeInboundForwarder((message) => queue.publishInbound(message)));
      // Delivery-status ticks and missed-call markers both flow back through
      // existing queues (send-result and inbound respectively) - no new pipe.
      transport.onMessageStatusUpdate(makeMessageStatusHandler((status) => queue.publishSendResult(status), tenantId));
      transport.onMissedCall(makeMissedCallHandler((message) => queue.publishInbound(message), tenantId));
      // Phone -> app read sync: a chat read on the provider's own phone rides
      // the same inbound queue, tagged read_sync, to clear posé's unread badge.
      transport.onConversationReadOnPhone(makeReadSyncForwarder((envelope) => queue.publishInbound(envelope), tenantId));
      transport.onConnectionEvent(async (event) => {
        // A close is resolved to the reconnect loop and NOT persisted
        // here: the loop decides whether it is a retry (no status write -
        // the row keeps its honest 'connecting'/'linked') or terminal
        // (give-up / logout below, which do persist + notify). Persisting
        // every close was the transient-'disconnected' bug: the app's
        // poll caught a snapshot mid-retry, froze on the disconnected
        // screen, and the pairing code that arrived seconds later was
        // never seen. Resolving from the RAW event with no await ahead of
        // it also keeps the old guarantee: a DB/SQS blip during the same
        // network failure that dropped the socket can never block the
        // reconnect itself.
        if (event.state === 'disconnected' || event.state === 'banned') {
          log.warn('connection ended', { state: event.state, status_code: event.statusCode });
          resolveConnection({ state: event.state, statusCode: event.statusCode });
          return;
        }
        if (event.state === 'linked') {
          everOpened = true;
          log.info('session linked');
        } else if (event.state === 'connecting') {
          log.info('connecting to WhatsApp');
        }
        try {
          await connectionStatus(event);
        } catch (error) {
          log.error('failed to persist connection status (session still proceeds)', { error });
        }
      });
      // Pairing mode (a phone number was supplied against an
      // unregistered auth state, Baileys' own precondition) vs the
      // default QR flow. In pairing mode we never surface a QR: the qr
      // event is just Baileys' signal that the socket is open and
      // WhatsApp is ready to link, which is the only safe moment to
      // call requestPairingCode - calling it at startup throws
      // "Connection Closed" (428) because the WebSocket is not open
      // yet, and that rejection previously crashed the whole worker.
      if (pairingPhoneNumber && !authState.creds.registered) {
        const handlePairingCode = makePairingCodeHandler(
          async (t, code) => {
            exitIfSuperseded(await sessions.updatePairingCode(t, code), 'persist pairing code');
          },
          (notifEvent) => queue.publishNotifEvent(notifEvent),
          tenantId,
        );
        let pairingRequested = false;
        transport.onQrCode(async () => {
          if (pairingRequested) return; // one code per connection; a reconnect re-arms this via a fresh transport
          pairingRequested = true;
          try {
            const code = await transport!.requestPairingCode(pairingPhoneNumber);
            // Never log the code itself (it authorizes a device link).
            log.info('pairing code generated');
            await handlePairingCode(code);
          } catch (error) {
            pairingRequested = false; // let the next qr retry rather than leaving the provider with no code
            log.error('failed to request pairing code', { error });
          }
        });
      } else {
        transport.onQrCode(
          makeQrCodeHandler(
            async (t, qr) => {
              exitIfSuperseded(await sessions.updateQrCode(t, qr), 'persist qr code');
            },
            (qrEvent) => queue.publishNotifEvent(qrEvent),
            tenantId,
          ),
        );
      }
    });

    transport = undefined;

    // A restartRequired (515) close is Baileys signalling a SUCCESSFUL
    // pair/registration, not a failure - it must reconnect-resume the
    // now-registered creds (see classifyDisconnect) and reset the backoff
    // counter, exactly like an established session that merely blipped.
    const restartRequired = connectionOutcome.statusCode === DISCONNECT_RESTART_REQUIRED;
    const wasLinked = everOpened || authState.creds.registered;
    const action = classifyDisconnect(connectionOutcome.state, wasLinked, restartRequired);

    if (action === 'stop-logged-out') {
      // A genuine logout of a device that WAS linked. Creds are dead;
      // wipe them and stop (clearAuthState also writes status 'banned').
      // Re-linking is a new, provider-initiated action. This is a
      // terminal outcome, so THIS is where the provider is notified -
      // per-close notifications are gone with per-close persists.
      log.warn('session logged out by WhatsApp; clearing credentials and stopping');
      try {
        await sessions.clearAuthState(tenantId);
      } catch (error) {
        log.error('failed to clear dead credentials', { error });
      }
      try {
        await queue.publishNotifEvent({ tenant_id: tenantId, event: 'session_disconnected', payload: { status: 'banned' } });
      } catch (error) {
        log.error('failed to publish session_disconnected', { error });
      }
      break;
    }

    // A healthy session that merely blipped resets the backoff; so does a
    // successful-pairing restart (515). A never-opening one accumulates
    // toward the cap.
    if (everOpened || restartRequired) reconnectAttempts = 0;
    // A REGISTERED session (a device that has linked) must stay available:
    // it reconnects forever with capped backoff, never giving up, so a WA
    // outage or a protocol blip can never leave it permanently dead. If its
    // credentials are genuinely gone WhatsApp sends a 401, which the
    // stop-logged-out branch above already handles. Only a NEVER-linked
    // session (a pairing code that expired with no human completing it)
    // still caps out - retrying that forever is pointless.
    const registered = authState.creds.registered;
    if (shouldGiveUp(registered, reconnectAttempts)) {
      log.error('giving up after max reconnect attempts; marking session disconnected', { attempts: reconnectAttempts });
      // The one non-logout close that IS terminal: persist 'disconnected'
      // (clearing the now-dead pairing/QR code) and notify the provider -
      // otherwise the row stays frozen at 'connecting' with a long-expired
      // code the app shows as fresh.
      try {
        await connectionStatus({ tenantId, state: 'disconnected', at: new Date().toISOString() });
      } catch (error) {
        log.error('failed to mark session disconnected after giving up', { error });
      }
      break;
    }

    const delayMs = computeBackoffMs(reconnectAttempts);
    reconnectAttempts += 1;
    log.info('reconnecting after backoff', {
      attempt: reconnectAttempts,
      max_attempts: registered ? 'unlimited' : MAX_RECONNECT_ATTEMPTS,
      delay_ms: delayMs,
      mode: action,
    });

    if (action === 'reconnect-resume') {
      // An established, linked session: reload persisted creds so the
      // retry resumes the real session with whatever was last saved.
      authState = ((await sessions.load(tenantId)) as BaileysAuthState | null) ?? authState;
    } else {
      // 'reconnect-fresh': the persisted creds are the half-registered
      // remains of a dead pre-link attempt. Reloading them triggers the
      // doomed passive-login 401. Start from a clean auth state so the
      // retry does a fresh registration and mints a new code, and
      // overwrite the stale creds in storage so a task restart is clean
      // too (status stays 'connecting' - saveAuthState never flips it).
      authState = { creds: initAuthCreds(), keys: {} };
      try {
        exitIfSuperseded(await sessions.saveAuthState(tenantId, authState), 'persist fresh pre-link credentials');
      } catch (error) {
        log.error('failed to persist fresh pre-link credentials', { error });
      }
    }
    await sleep(delayMs);
  }

  log.info('worker main loop exited');
}

if (process.env.RUN_BAILEYS_WORKER === 'true') {
  const rootLog = createLogger();
  // Safety net for a long-lived per-tenant worker: a single stray
  // promise rejection from deep inside Baileys' async event handlers
  // (e.g. a requestPairingCode that raced the socket) must never take
  // the whole process down - that is exactly the silent-death class of
  // bug the reconnect loop exists to survive. Log and keep running; a
  // genuinely fatal path still surfaces through main()'s own catch.
  process.on('unhandledRejection', (reason) => {
    rootLog.error('unhandled rejection (kept alive)', { error: reason });
  });
  // Exit the moment ECS asks us to stop. Every second a superseded
  // worker lingers after StopTask is a second it can still fight its
  // successor over the WhatsApp socket (live evidence: a stopped task
  // survived 68s and kept re-persisting creds the API had just wiped).
  // No DB writes on the way out - the successor owns the row.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      rootLog.info('stop signal received; exiting', { signal });
      process.exit(0);
    });
  }
  main(rootLog)
    .then(() => {
      // The connect/reconnect loop ended for good (banned, or max
      // reconnects exhausted). Exit so ECS actually stops the task and a
      // fresh re-link launches a brand-new one - without this, the
      // detached outbound loop keeps the event loop alive and the dead
      // worker lingers as a RUNNING task forever, looking alive while
      // being connected to nothing.
      rootLog.info('worker done; exiting');
      process.exit(0);
    })
    .catch((error: unknown) => {
      // A fatal setup error (missing env, DB unreachable): log and exit
      // non-zero so ECS replaces the task, rather than lingering half-dead.
      rootLog.error('fatal error; exiting', { error });
      process.exit(1);
    });
}
