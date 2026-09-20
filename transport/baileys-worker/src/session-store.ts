/**
 * Baileys multi-device auth state persistence (SPEC.md section 9.2).
 * Serializes to JSON, encrypts via an injected KMS interface (so this
 * is unit-testable without AWS - AwsKmsClient below is the one-line
 * production implementation), and stores in
 * wa_sessions.auth_state_enc. Container restart without re-scanning is
 * the property under test: save() then load() must round-trip to the
 * same auth state.
 *
 * Uses Baileys' own BufferJSON replacer/reviver, not plain
 * JSON.stringify/parse - the auth state's key material is real
 * Buffer/Uint8Array values, and plain JSON.parse only gives back a
 * plain {type: 'Buffer', data: [...]} object, not an actual Buffer.
 * Confirmed by hand against a real WhatsApp account: linking
 * succeeded, but the very next reconnect (which loads the
 * just-persisted state back) crashed inside Baileys' noise-handler
 * encryption step with "The data argument must be of type string or
 * an instance of Buffer" - the reloaded "key" was that plain object,
 * not a Buffer real crypto code could use.
 */
import { DecryptCommand, GenerateDataKeyCommand, type KMSClient } from '@aws-sdk/client-kms';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { BufferJSON } from '@whiskeysockets/baileys';

export interface KmsClient {
  encrypt(plaintext: Buffer): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<Buffer>;
}

// Envelope encryption. A direct KMS Encrypt caps plaintext at 4096 bytes,
// but a fully-LINKED Baileys auth state (signal sessions + app-state-sync
// keys + identity keys) is many KB - so direct Encrypt threw
// ValidationException ("plaintext ... length less than or equal to 4096")
// on every creds.update after a real link, and the linked session was
// never persisted (fine pre-link, where the state is tiny, which is why it
// passed every test and only broke against a real linked account). Instead
// we ask KMS for a data key, encrypt the blob locally with AES-256-GCM, and
// store the KMS-wrapped data key next to the ciphertext; only the 32-byte
// data key ever transits KMS, so the size cap no longer applies.
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class AwsKmsClient implements KmsClient {
  constructor(
    private readonly client: KMSClient,
    private readonly keyId: string,
  ) {}

  // Layout: [4B wrapped-key length][wrapped data key][12B iv][16B auth tag][ciphertext]
  async encrypt(plaintext: Buffer): Promise<Buffer> {
    const dk = await this.client.send(new GenerateDataKeyCommand({ KeyId: this.keyId, KeySpec: 'AES_256' }));
    if (!dk.Plaintext || !dk.CiphertextBlob) throw new Error('kms GenerateDataKey returned no key');
    const dataKey = Buffer.from(dk.Plaintext);
    const wrappedKey = Buffer.from(dk.CiphertextBlob);
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', dataKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    dataKey.fill(0); // do not leave the plaintext data key lying in memory
    const len = Buffer.alloc(4);
    len.writeUInt32BE(wrappedKey.length, 0);
    return Buffer.concat([len, wrappedKey, iv, authTag, ciphertext]);
  }

  async decrypt(ciphertext: Buffer): Promise<Buffer> {
    const wrappedKeyLen = ciphertext.readUInt32BE(0);
    let offset = 4;
    const wrappedKey = ciphertext.subarray(offset, offset + wrappedKeyLen);
    offset += wrappedKeyLen;
    const iv = ciphertext.subarray(offset, offset + IV_BYTES);
    offset += IV_BYTES;
    const authTag = ciphertext.subarray(offset, offset + TAG_BYTES);
    offset += TAG_BYTES;
    const payload = ciphertext.subarray(offset);
    const dk = await this.client.send(new DecryptCommand({ CiphertextBlob: wrappedKey }));
    if (!dk.Plaintext) throw new Error('kms decrypt returned no plaintext');
    const dataKey = Buffer.from(dk.Plaintext);
    const decipher = createDecipheriv('aes-256-gcm', dataKey, iv);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(payload), decipher.final()]);
    dataKey.fill(0);
    return plaintext;
  }
}

export type SessionStatus = 'linked' | 'connecting' | 'disconnected' | 'banned';

// Structural: a pg.Pool (or pg.Client) satisfies this in production;
// tests use a plain fake with no pg mocking required. rowCount is
// optional so simple fakes that never report it keep working.
export interface PgLike {
  query(text: string, params: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }>;
}

// Write methods resolve true when the write landed and false when it was
// FENCED OUT: the wa_sessions row no longer records this task as the
// tenant's worker (see ownerTaskArn below), so the write was a no-op and
// the caller is running as a superseded ghost.
export interface SessionRepository {
  save(tenantId: string, authState: unknown, status: SessionStatus): Promise<boolean>;
  saveAuthState(tenantId: string, authState: unknown): Promise<boolean>;
  load(tenantId: string): Promise<unknown | null>;
  updateStatus(tenantId: string, status: SessionStatus): Promise<boolean>;
  updateQrCode(tenantId: string, qrCode: string): Promise<boolean>;
  updatePairingCode(tenantId: string, pairingCode: string): Promise<boolean>;
  clearAuthState(tenantId: string): Promise<boolean>;
  /** Liveness beat: moves last_seen_at so the supervisor can tell a live
   * worker from a wedged one. Fenced like every other write. */
  touch(tenantId: string): Promise<boolean>;
}

export class EncryptedPgSessionRepository implements SessionRepository {
  // ownerTaskArn is THIS worker's own ECS task ARN. When set, every write
  // carries `AND worker_task_id = ownerTaskArn`, so only the task the
  // API/supervisor recorded in the row can touch it. This is the fence
  // that broke the number-change relink: a superseded-but-still-running
  // worker (a StopTask takes tens of seconds to land; an untracked ghost
  // never gets one) kept re-persisting its in-memory REGISTERED creds
  // after the API wiped auth_state_enc, so the freshly launched pairing
  // worker loaded the old registration, skipped pairing entirely, and
  // fought the ghost over one WhatsApp session (conflict/440 ping-pong)
  // while the row's status thrashed linked/disconnected. Fenced, a
  // superseded worker's writes are rejected the instant the row records a
  // newer task (or NULL after a disconnect), whatever the stale process
  // does. Undefined (tests, local runs, no ECS metadata) keeps the
  // historical unfenced upserts.
  constructor(
    private readonly pool: PgLike,
    private readonly kms: KmsClient,
    private readonly ownerTaskArn?: string,
  ) {}

  // True unless the store can prove the write was FENCED out: fencing off
  // means always accepted (historical behaviour), and a driver that does
  // not report rowCount cannot prove anything either.
  private accepted(result: { rowCount?: number | null }): boolean {
    if (!this.ownerTaskArn) return true;
    return result.rowCount === undefined || result.rowCount === null || result.rowCount > 0;
  }

  async save(tenantId: string, authState: unknown, status: SessionStatus): Promise<boolean> {
    const plaintext = Buffer.from(JSON.stringify(authState, BufferJSON.replacer), 'utf8');
    const encrypted = await this.kms.encrypt(plaintext);
    if (this.ownerTaskArn) {
      const result = await this.pool.query(
        'UPDATE wa_sessions SET auth_state_enc = $2, status = $3, last_seen_at = now() ' +
          'WHERE tenant_id = $1 AND worker_task_id = $4',
        [tenantId, encrypted, status, this.ownerTaskArn],
      );
      return this.accepted(result);
    }
    await this.pool.query(
      'INSERT INTO wa_sessions (tenant_id, auth_state_enc, status, last_seen_at) VALUES ($1, $2, $3, now()) ' +
        'ON CONFLICT (tenant_id) DO UPDATE SET auth_state_enc = $2, status = $3, last_seen_at = now()',
      [tenantId, encrypted, status],
    );
    return true;
  }

  async saveAuthState(tenantId: string, authState: unknown): Promise<boolean> {
    // Persist the auth state WITHOUT touching status. Baileys fires
    // creds.update throughout a session - crucially the instant a
    // pairing code is requested, long before the device is actually
    // linked. Forcing status to 'linked' here (the old behaviour)
    // flipped the DB to 'linked' mid-pairing, so the app left the code
    // screen and hid the code from the provider before they could enter
    // it. Status is owned solely by real connection events
    // (updateStatus); creds only persist key material. The 'connecting'
    // default applies only to the brand-new-row case (no session yet),
    // which is itself a session mid-link.
    const plaintext = Buffer.from(JSON.stringify(authState, BufferJSON.replacer), 'utf8');
    const encrypted = await this.kms.encrypt(plaintext);
    if (this.ownerTaskArn) {
      const result = await this.pool.query(
        'UPDATE wa_sessions SET auth_state_enc = $2, last_seen_at = now() WHERE tenant_id = $1 AND worker_task_id = $3',
        [tenantId, encrypted, this.ownerTaskArn],
      );
      return this.accepted(result);
    }
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, auth_state_enc, status, last_seen_at) VALUES ($1, $2, 'connecting', now()) " +
        'ON CONFLICT (tenant_id) DO UPDATE SET auth_state_enc = $2, last_seen_at = now()',
      [tenantId, encrypted],
    );
    return true;
  }

  async load(tenantId: string): Promise<unknown | null> {
    const result = await this.pool.query('SELECT auth_state_enc FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
    const row = result.rows[0];
    if (!row?.auth_state_enc) return null;
    const decrypted = await this.kms.decrypt(row.auth_state_enc);
    return JSON.parse(decrypted.toString('utf8'), BufferJSON.reviver);
  }

  async updateStatus(tenantId: string, status: SessionStatus): Promise<boolean> {
    if (status === 'connecting') {
      // Keep any live qr/pairing code. Baileys can emit a 'connecting'
      // connection.update AFTER requestPairingCode already stamped a code
      // onto the session; clearing the code here (the old behaviour) wiped
      // a fresh code the provider still needed, and the worker's one-shot
      // per-connection guard then refused to mint another - a dead end.
      const result = await this.pool.query(
        `UPDATE wa_sessions SET status = $1, last_seen_at = now() WHERE tenant_id = $2${this.fence(3)}`,
        [status, tenantId, ...this.fenceParams()],
      );
      return this.accepted(result);
    }
    // linked / disconnected / banned: whatever code was on screen is now
    // stale, so clear it (and its timestamp) along with the status.
    const result = await this.pool.query(
      'UPDATE wa_sessions SET status = $1, qr_code = NULL, pairing_code = NULL, pairing_code_created_at = NULL, ' +
        `last_seen_at = now() WHERE tenant_id = $2${this.fence(3)}`,
      [status, tenantId, ...this.fenceParams()],
    );
    return this.accepted(result);
  }

  async clearAuthState(tenantId: string): Promise<boolean> {
    // Called when WhatsApp logs the device out (a 401/banned close):
    // the persisted creds are now permanently dead, so wipe them.
    // Without this, every future re-link reloads the same dead creds,
    // WhatsApp rejects them again, and the session can never recover -
    // clearing lets the next link start from initAuthCreds() and
    // request a fresh QR/pairing code instead. Status stays 'banned'
    // so the app still shows the disconnected state and its re-link
    // affordance. Fenced like every other write: a superseded worker's
    // logout must never wipe the creds its successor just paired.
    const result = await this.pool.query(
      "UPDATE wa_sessions SET auth_state_enc = NULL, status = 'banned', qr_code = NULL, pairing_code = NULL, " +
        `last_seen_at = now() WHERE tenant_id = $1${this.fence(2)}`,
      [tenantId, ...this.fenceParams()],
    );
    return this.accepted(result);
  }

  async updateQrCode(tenantId: string, qrCode: string): Promise<boolean> {
    if (this.ownerTaskArn) {
      // Fenced runs never need the insert half of the historical upsert:
      // whatever recorded this task's ARN in the row (the API's link
      // endpoint, the supervisor's relaunch) created the row first.
      const result = await this.pool.query(
        "UPDATE wa_sessions SET qr_code = $2, status = 'connecting', last_seen_at = now() WHERE tenant_id = $1 AND worker_task_id = $3",
        [tenantId, qrCode, this.ownerTaskArn],
      );
      return this.accepted(result);
    }
    // Upsert, not a plain UPDATE: the very first QR for a brand-new
    // tenant can arrive before any wa_sessions row exists yet, if the
    // link-triggering endpoint has not pre-created one.
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, qr_code, status, last_seen_at) VALUES ($1, $2, 'connecting', now()) " +
        'ON CONFLICT (tenant_id) DO UPDATE SET qr_code = $2, status = \'connecting\', last_seen_at = now()',
      [tenantId, qrCode],
    );
    return true;
  }

  async updatePairingCode(tenantId: string, pairingCode: string): Promise<boolean> {
    if (this.ownerTaskArn) {
      const result = await this.pool.query(
        "UPDATE wa_sessions SET pairing_code = $2, pairing_code_created_at = now(), status = 'connecting', " +
          'last_seen_at = now() WHERE tenant_id = $1 AND worker_task_id = $3',
        [tenantId, pairingCode, this.ownerTaskArn],
      );
      return this.accepted(result);
    }
    // Same upsert reasoning as updateQrCode above - requestPairingCode
    // can return before any wa_sessions row exists yet. Stamp
    // pairing_code_created_at so the app can show the code's REAL
    // remaining validity rather than a client timer that resets on mount.
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, pairing_code, pairing_code_created_at, status, last_seen_at) VALUES ($1, $2, now(), 'connecting', now()) " +
        "ON CONFLICT (tenant_id) DO UPDATE SET pairing_code = $2, pairing_code_created_at = now(), status = 'connecting', last_seen_at = now()",
      [tenantId, pairingCode],
    );
    return true;
  }

  // Liveness beat. A wedged worker is the failure this exists for: the
  // process stays up and the ECS task stays RUNNING, but the socket never
  // reconnects, so nothing else here ever writes and the session sits at
  // 'connecting' forever with nobody serving the number (observed: a 503
  // close whose reconnect never completed, silent for three days). Only
  // the row's recorded worker may beat, so a superseded task cannot keep
  // a dead session looking alive.
  async touch(tenantId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE wa_sessions SET last_seen_at = now() WHERE tenant_id = $1${this.fence(2)}`,
      [tenantId, ...this.fenceParams()],
    );
    return this.accepted(result);
  }

  // SQL fragment + params appending the ownership fence to an UPDATE's
  // WHERE clause; empty when unfenced. nextIndex is the placeholder number
  // the fence parameter takes.
  private fence(nextIndex: number): string {
    return this.ownerTaskArn ? ` AND worker_task_id = $${nextIndex}` : '';
  }

  private fenceParams(): string[] {
    return this.ownerTaskArn ? [this.ownerTaskArn] : [];
  }
}
