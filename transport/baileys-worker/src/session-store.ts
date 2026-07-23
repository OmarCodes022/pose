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
import { DecryptCommand, EncryptCommand, type KMSClient } from '@aws-sdk/client-kms';
import { BufferJSON } from '@whiskeysockets/baileys';

export interface KmsClient {
  encrypt(plaintext: Buffer): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<Buffer>;
}

export class AwsKmsClient implements KmsClient {
  constructor(
    private readonly client: KMSClient,
    private readonly keyId: string,
  ) {}

  async encrypt(plaintext: Buffer): Promise<Buffer> {
    const result = await this.client.send(new EncryptCommand({ KeyId: this.keyId, Plaintext: plaintext }));
    if (!result.CiphertextBlob) throw new Error('kms encrypt returned no ciphertext');
    return Buffer.from(result.CiphertextBlob);
  }

  async decrypt(ciphertext: Buffer): Promise<Buffer> {
    const result = await this.client.send(new DecryptCommand({ CiphertextBlob: ciphertext }));
    if (!result.Plaintext) throw new Error('kms decrypt returned no plaintext');
    return Buffer.from(result.Plaintext);
  }
}

export type SessionStatus = 'linked' | 'connecting' | 'disconnected' | 'banned';

// Structural: a pg.Pool (or pg.Client) satisfies this in production;
// tests use a plain fake with no pg mocking required.
export interface PgLike {
  query(text: string, params: unknown[]): Promise<{ rows: any[] }>;
}

export interface SessionRepository {
  save(tenantId: string, authState: unknown, status: SessionStatus): Promise<void>;
  saveAuthState(tenantId: string, authState: unknown): Promise<void>;
  load(tenantId: string): Promise<unknown | null>;
  updateStatus(tenantId: string, status: SessionStatus): Promise<void>;
  updateQrCode(tenantId: string, qrCode: string): Promise<void>;
  updatePairingCode(tenantId: string, pairingCode: string): Promise<void>;
  clearAuthState(tenantId: string): Promise<void>;
}

export class EncryptedPgSessionRepository implements SessionRepository {
  constructor(
    private readonly pool: PgLike,
    private readonly kms: KmsClient,
  ) {}

  async save(tenantId: string, authState: unknown, status: SessionStatus): Promise<void> {
    const plaintext = Buffer.from(JSON.stringify(authState, BufferJSON.replacer), 'utf8');
    const encrypted = await this.kms.encrypt(plaintext);
    await this.pool.query(
      'INSERT INTO wa_sessions (tenant_id, auth_state_enc, status, last_seen_at) VALUES ($1, $2, $3, now()) ' +
        'ON CONFLICT (tenant_id) DO UPDATE SET auth_state_enc = $2, status = $3, last_seen_at = now()',
      [tenantId, encrypted, status],
    );
  }

  async saveAuthState(tenantId: string, authState: unknown): Promise<void> {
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
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, auth_state_enc, status, last_seen_at) VALUES ($1, $2, 'connecting', now()) " +
        'ON CONFLICT (tenant_id) DO UPDATE SET auth_state_enc = $2, last_seen_at = now()',
      [tenantId, encrypted],
    );
  }

  async load(tenantId: string): Promise<unknown | null> {
    const result = await this.pool.query('SELECT auth_state_enc FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
    const row = result.rows[0];
    if (!row?.auth_state_enc) return null;
    const decrypted = await this.kms.decrypt(row.auth_state_enc);
    return JSON.parse(decrypted.toString('utf8'), BufferJSON.reviver);
  }

  async updateStatus(tenantId: string, status: SessionStatus): Promise<void> {
    if (status === 'connecting') {
      // Keep any live qr/pairing code. Baileys can emit a 'connecting'
      // connection.update AFTER requestPairingCode already stamped a code
      // onto the session; clearing the code here (the old behaviour) wiped
      // a fresh code the provider still needed, and the worker's one-shot
      // per-connection guard then refused to mint another - a dead end.
      await this.pool.query('UPDATE wa_sessions SET status = $1, last_seen_at = now() WHERE tenant_id = $2', [status, tenantId]);
      return;
    }
    // linked / disconnected / banned: whatever code was on screen is now
    // stale, so clear it (and its timestamp) along with the status.
    await this.pool.query(
      'UPDATE wa_sessions SET status = $1, qr_code = NULL, pairing_code = NULL, pairing_code_created_at = NULL, last_seen_at = now() WHERE tenant_id = $2',
      [status, tenantId],
    );
  }

  async clearAuthState(tenantId: string): Promise<void> {
    // Called when WhatsApp logs the device out (a 401/banned close):
    // the persisted creds are now permanently dead, so wipe them.
    // Without this, every future re-link reloads the same dead creds,
    // WhatsApp rejects them again, and the session can never recover -
    // clearing lets the next link start from initAuthCreds() and
    // request a fresh QR/pairing code instead. Status stays 'banned'
    // so the app still shows the disconnected state and its re-link
    // affordance.
    await this.pool.query(
      "UPDATE wa_sessions SET auth_state_enc = NULL, status = 'banned', qr_code = NULL, pairing_code = NULL, last_seen_at = now() WHERE tenant_id = $1",
      [tenantId],
    );
  }

  async updateQrCode(tenantId: string, qrCode: string): Promise<void> {
    // Upsert, not a plain UPDATE: the very first QR for a brand-new
    // tenant can arrive before any wa_sessions row exists yet, if the
    // link-triggering endpoint has not pre-created one.
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, qr_code, status, last_seen_at) VALUES ($1, $2, 'connecting', now()) " +
        'ON CONFLICT (tenant_id) DO UPDATE SET qr_code = $2, status = \'connecting\', last_seen_at = now()',
      [tenantId, qrCode],
    );
  }

  async updatePairingCode(tenantId: string, pairingCode: string): Promise<void> {
    // Same upsert reasoning as updateQrCode above - requestPairingCode
    // can return before any wa_sessions row exists yet. Stamp
    // pairing_code_created_at so the app can show the code's REAL
    // remaining validity rather than a client timer that resets on mount.
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, pairing_code, pairing_code_created_at, status, last_seen_at) VALUES ($1, $2, now(), 'connecting', now()) " +
        "ON CONFLICT (tenant_id) DO UPDATE SET pairing_code = $2, pairing_code_created_at = now(), status = 'connecting', last_seen_at = now()",
      [tenantId, pairingCode],
    );
  }
}
