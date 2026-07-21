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
  load(tenantId: string): Promise<unknown | null>;
  updateStatus(tenantId: string, status: SessionStatus): Promise<void>;
  updateQrCode(tenantId: string, qrCode: string): Promise<void>;
  updatePairingCode(tenantId: string, pairingCode: string): Promise<void>;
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

  async load(tenantId: string): Promise<unknown | null> {
    const result = await this.pool.query('SELECT auth_state_enc FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
    const row = result.rows[0];
    if (!row?.auth_state_enc) return null;
    const decrypted = await this.kms.decrypt(row.auth_state_enc);
    return JSON.parse(decrypted.toString('utf8'), BufferJSON.reviver);
  }

  async updateStatus(tenantId: string, status: SessionStatus): Promise<void> {
    // A pending QR or pairing code is only ever meaningful while status
    // stays 'connecting' - any status change (linked, disconnected,
    // banned) makes whatever code was on screen stale, so both are
    // always cleared here rather than tracked separately.
    await this.pool.query(
      'UPDATE wa_sessions SET status = $1, qr_code = NULL, pairing_code = NULL, last_seen_at = now() WHERE tenant_id = $2',
      [status, tenantId],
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
    // can return before any wa_sessions row exists yet.
    await this.pool.query(
      "INSERT INTO wa_sessions (tenant_id, pairing_code, status, last_seen_at) VALUES ($1, $2, 'connecting', now()) " +
        'ON CONFLICT (tenant_id) DO UPDATE SET pairing_code = $2, status = \'connecting\', last_seen_at = now()',
      [tenantId, pairingCode],
    );
  }
}
