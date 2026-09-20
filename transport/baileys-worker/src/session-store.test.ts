import { randomUUID } from 'node:crypto';
import type { KMSClient } from '@aws-sdk/client-kms';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { AwsKmsClient, EncryptedPgSessionRepository, type KmsClient, type PgLike } from './session-store.js';

// Stands in for a real KMS client. GenerateDataKey returns a fixed 32-byte
// key and a "wrapped" form (a prefix), and Decrypt unwraps it - enough to
// exercise the AES-256-GCM envelope round-trip without AWS.
const WRAP = Buffer.from('WRAP:');
class FakeKMSClient {
  async send(command: { input?: Record<string, unknown> }): Promise<unknown> {
    const input = command.input ?? {};
    if ('KeySpec' in input) {
      const key = Buffer.alloc(32, 7);
      return { Plaintext: new Uint8Array(key), CiphertextBlob: new Uint8Array(Buffer.concat([WRAP, key])) };
    }
    if ('CiphertextBlob' in input) {
      const blob = Buffer.from(input.CiphertextBlob as Uint8Array);
      return { Plaintext: new Uint8Array(blob.subarray(WRAP.length)) };
    }
    throw new Error('unexpected KMS command');
  }
}

describe('AwsKmsClient envelope encryption', () => {
  const make = () => new AwsKmsClient(new FakeKMSClient() as unknown as KMSClient, 'key-arn');

  it('round-trips a plaintext far larger than the 4096-byte direct-KMS-Encrypt limit', async () => {
    // The exact case that broke a real linked session: a fully-linked auth
    // state is many KB. Direct KMS Encrypt caps at 4096; envelope must not.
    const kms = make();
    const big = Buffer.from('x'.repeat(20_000));
    expect((await kms.decrypt(await kms.encrypt(big))).equals(big)).toBe(true);
  });

  it('uses a random iv so identical plaintext yields different ciphertext', async () => {
    const kms = make();
    const p = Buffer.from('creds');
    const a = await kms.encrypt(p);
    const b = await kms.encrypt(p);
    expect(a.equals(b)).toBe(false);
    expect((await kms.decrypt(a)).equals(p)).toBe(true);
  });
});

class FakeKmsClient implements KmsClient {
  async encrypt(plaintext: Buffer): Promise<Buffer> {
    return Buffer.from(`ENC:${plaintext.toString('base64')}`, 'utf8');
  }
  async decrypt(ciphertext: Buffer): Promise<Buffer> {
    const base64 = ciphertext.toString('utf8').replace(/^ENC:/, '');
    return Buffer.from(base64, 'base64');
  }
}

class FakePg implements PgLike {
  rows = new Map<string, { auth_state_enc?: Buffer; status: string; qr_code?: string; pairing_code?: string }>();

  async query(text: string, params: unknown[]): Promise<{ rows: any[] }> {
    if (text.includes('INSERT INTO wa_sessions') && text.includes('auth_state_enc')) {
      // saveAuthState: two params, preserves the existing status on conflict.
      if (params.length === 2) {
        const [tenantId, encrypted] = params as [string, Buffer];
        const existing = this.rows.get(tenantId);
        this.rows.set(tenantId, { ...existing, auth_state_enc: encrypted, status: existing?.status ?? 'connecting' });
        return { rows: [] };
      }
      // save: three params, overwrites status.
      const [tenantId, encrypted, status] = params as [string, Buffer, string];
      this.rows.set(tenantId, { auth_state_enc: encrypted, status });
      return { rows: [] };
    }
    if (text.includes('INSERT INTO wa_sessions') && text.includes('pairing_code')) {
      const [tenantId, pairingCode] = params as [string, string];
      const existing = this.rows.get(tenantId);
      this.rows.set(tenantId, { auth_state_enc: existing?.auth_state_enc, status: 'connecting', pairing_code: pairingCode });
      return { rows: [] };
    }
    if (text.includes('INSERT INTO wa_sessions') && text.includes('qr_code')) {
      const [tenantId, qrCode] = params as [string, string];
      const existing = this.rows.get(tenantId);
      this.rows.set(tenantId, { auth_state_enc: existing?.auth_state_enc, status: 'connecting', qr_code: qrCode });
      return { rows: [] };
    }
    if (text.startsWith('SELECT auth_state_enc')) {
      const [tenantId] = params as [string];
      const row = this.rows.get(tenantId);
      return { rows: row?.auth_state_enc ? [{ auth_state_enc: row.auth_state_enc }] : [] };
    }
    if (text.startsWith('UPDATE wa_sessions') && text.includes('auth_state_enc = NULL')) {
      const [tenantId] = params as [string];
      const existing = this.rows.get(tenantId);
      if (existing) {
        existing.auth_state_enc = undefined;
        existing.status = 'banned';
        existing.qr_code = undefined;
        existing.pairing_code = undefined;
      }
      return { rows: [] };
    }
    if (text.startsWith('UPDATE wa_sessions')) {
      const [status, tenantId] = params as [string, string];
      const existing = this.rows.get(tenantId);
      if (existing) {
        existing.status = status;
        // Only the terminal-status update clears the code (its SQL
        // contains `pairing_code = NULL`); the 'connecting' update leaves
        // a live code in place.
        if (text.includes('pairing_code = NULL')) {
          existing.qr_code = undefined;
          existing.pairing_code = undefined;
        }
      }
      return { rows: [] };
    }
    throw new Error(`unexpected query: ${text}`);
  }
}

describe('EncryptedPgSessionRepository with fakes', () => {
  it('round-trips auth state through encrypt then decrypt', async () => {
    const repo = new EncryptedPgSessionRepository(new FakePg(), new FakeKmsClient());
    const authState = { creds: { me: { id: '123' } }, keys: {} };
    await repo.save('tenant-1', authState, 'linked');
    expect(await repo.load('tenant-1')).toEqual(authState);
  });

  it('round-trips real Buffer key material as actual Buffers, not plain objects', async () => {
    // The bug this guards against: plain JSON.stringify/parse turns a
    // Buffer into {type: 'Buffer', data: [...]} on the way back out -
    // confirmed by hand against a real WhatsApp account, where exactly
    // this corruption crashed Baileys' own encryption code on the
    // next reconnect after a save/load round trip.
    const repo = new EncryptedPgSessionRepository(new FakePg(), new FakeKmsClient());
    const authState = { creds: { signedIdentityKey: Buffer.from([1, 2, 3, 4]) }, keys: {} };
    await repo.save('tenant-1', authState, 'linked');

    const loaded = (await repo.load('tenant-1')) as typeof authState;

    expect(Buffer.isBuffer(loaded.creds.signedIdentityKey)).toBe(true);
    expect(loaded.creds.signedIdentityKey).toEqual(Buffer.from([1, 2, 3, 4]));
  });

  it('returns null when nothing is saved yet', async () => {
    const repo = new EncryptedPgSessionRepository(new FakePg(), new FakeKmsClient());
    expect(await repo.load('unknown-tenant')).toBeNull();
  });

  it('updateStatus changes status without touching stored auth state', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.save('tenant-1', { a: 1 }, 'connecting');
    await repo.updateStatus('tenant-1', 'linked');
    expect(pg.rows.get('tenant-1')?.status).toBe('linked');
    expect(await repo.load('tenant-1')).toEqual({ a: 1 });
  });

  it('updateQrCode creates a row and sets status to connecting for a brand new tenant', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updateQrCode('tenant-1', 'raw-qr-string');
    expect(pg.rows.get('tenant-1')).toMatchObject({ qr_code: 'raw-qr-string', status: 'connecting' });
  });

  it('updateStatus clears a pending qr_code', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updateQrCode('tenant-1', 'raw-qr-string');
    await repo.updateStatus('tenant-1', 'linked');
    expect(pg.rows.get('tenant-1')?.qr_code).toBeUndefined();
  });

  it('updatePairingCode creates a row and sets status to connecting for a brand new tenant', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updatePairingCode('tenant-1', 'ABCD1234');
    expect(pg.rows.get('tenant-1')).toMatchObject({ pairing_code: 'ABCD1234', status: 'connecting' });
  });

  it('updateStatus clears a pending pairing_code', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updatePairingCode('tenant-1', 'ABCD1234');
    await repo.updateStatus('tenant-1', 'linked');
    expect(pg.rows.get('tenant-1')?.pairing_code).toBeUndefined();
  });

  it('saveAuthState persists credentials without flipping status to linked', async () => {
    // Guards the real bug: Baileys fires creds.update the moment a
    // pairing code is requested. If that forced status to 'linked', the
    // app would leave the code screen and hide the code mid-pairing.
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    // A session mid-pairing: status connecting, code on screen.
    await repo.updatePairingCode('tenant-1', 'ABCD1234');
    expect(pg.rows.get('tenant-1')?.status).toBe('connecting');

    // creds.update fires during pairing -> saveAuthState.
    await repo.saveAuthState('tenant-1', { creds: { pairingCode: 'ABCD1234' }, keys: {} });

    // Credentials are now stored, but status must stay 'connecting'.
    expect(pg.rows.get('tenant-1')?.status).toBe('connecting');
    expect(await repo.load('tenant-1')).toEqual({ creds: { pairingCode: 'ABCD1234' }, keys: {} });
  });

  it('saveAuthState defaults a brand-new session row to connecting', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.saveAuthState('tenant-1', { creds: {}, keys: {} });
    expect(pg.rows.get('tenant-1')?.status).toBe('connecting');
  });

  it('clearAuthState wipes stored creds and marks the session banned so a fresh link can start', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.save('tenant-1', { creds: { registered: true }, keys: {} }, 'linked');
    expect(pg.rows.get('tenant-1')?.auth_state_enc).toBeDefined();

    await repo.clearAuthState('tenant-1');

    expect(pg.rows.get('tenant-1')?.auth_state_enc).toBeUndefined();
    expect(pg.rows.get('tenant-1')?.status).toBe('banned');
    // The point of the wipe: the next load starts from nothing, so the
    // worker rebuilds a fresh auth state instead of the dead creds.
    expect(await repo.load('tenant-1')).toBeNull();
  });

  it("updateStatus('connecting') keeps a live pairing code on screen", async () => {
    // Guards the real bug: Baileys can emit a 'connecting' update AFTER
    // the pairing code was minted. Clearing the code here wiped a fresh
    // code the provider still needed, and the one-shot guard then refused
    // to mint another - a dead end.
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updatePairingCode('tenant-1', 'ABCD1234');
    await repo.updateStatus('tenant-1', 'connecting');
    expect(pg.rows.get('tenant-1')?.pairing_code).toBe('ABCD1234');
    expect(pg.rows.get('tenant-1')?.status).toBe('connecting');
  });

  it("updateStatus('disconnected') clears the now-dead code", async () => {
    // The give-up path marks the session disconnected; the stale code
    // must go so the app returns to the entry screen instead of showing
    // a fresh-looking code the provider never requested.
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.updatePairingCode('tenant-1', 'ABCD1234');
    await repo.updateStatus('tenant-1', 'disconnected');
    expect(pg.rows.get('tenant-1')?.pairing_code).toBeUndefined();
    expect(pg.rows.get('tenant-1')?.status).toBe('disconnected');
  });
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('EncryptedPgSessionRepository against a real postgres', () => {
  it('round-trips through a real wa_sessions row and survives a status update', async () => {
    const client = new Client({ connectionString: testDatabaseUrl });
    await client.connect();
    try {
      const tenantId = randomUUID();
      await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
      await client.query(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone) " +
          "VALUES ($1, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
        [tenantId],
      );

      const repo = new EncryptedPgSessionRepository(client, new FakeKmsClient());
      const authState = { creds: { me: { id: '123' } }, keys: { preKeys: {} } };
      await repo.save(tenantId, authState, 'linked');
      expect(await repo.load(tenantId)).toEqual(authState);

      await repo.updateStatus(tenantId, 'disconnected');
      const statusRow = await client.query('SELECT status FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
      expect(statusRow.rows[0].status).toBe('disconnected');
    } finally {
      await client.end();
    }
  });

  it('updateQrCode creates a row for a brand new tenant and updateStatus clears it', async () => {
    const client = new Client({ connectionString: testDatabaseUrl });
    await client.connect();
    try {
      const tenantId = randomUUID();
      await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
      await client.query(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone) " +
          "VALUES ($1, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
        [tenantId],
      );

      const repo = new EncryptedPgSessionRepository(client, new FakeKmsClient());
      await repo.updateQrCode(tenantId, 'raw-qr-string');
      const qrRow = await client.query('SELECT qr_code, status FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
      expect(qrRow.rows[0]).toMatchObject({ qr_code: 'raw-qr-string', status: 'connecting' });

      await repo.updateStatus(tenantId, 'linked');
      const linkedRow = await client.query('SELECT qr_code FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
      expect(linkedRow.rows[0].qr_code).toBeNull();
    } finally {
      await client.end();
    }
  });

  it('updatePairingCode creates a row for a brand new tenant and updateStatus clears it', async () => {
    const client = new Client({ connectionString: testDatabaseUrl });
    await client.connect();
    try {
      const tenantId = randomUUID();
      await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
      await client.query(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone) " +
          "VALUES ($1, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
        [tenantId],
      );

      const repo = new EncryptedPgSessionRepository(client, new FakeKmsClient());
      await repo.updatePairingCode(tenantId, 'ABCD1234');
      const pairingRow = await client.query('SELECT pairing_code, status FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
      expect(pairingRow.rows[0]).toMatchObject({ pairing_code: 'ABCD1234', status: 'connecting' });

      await repo.updateStatus(tenantId, 'linked');
      const linkedRow = await client.query('SELECT pairing_code FROM wa_sessions WHERE tenant_id = $1', [tenantId]);
      expect(linkedRow.rows[0].pairing_code).toBeNull();
    } finally {
      await client.end();
    }
  });
});

// Records every statement so fenced SQL + params are assertable, and
// reports a configurable rowCount the way a real pg.Pool does - rowCount 0
// is how Postgres tells a fenced worker its ownership predicate matched
// nothing.
class RecordingPg implements PgLike {
  statements: { text: string; params: unknown[] }[] = [];
  rowCount = 1;

  async query(text: string, params: unknown[]): Promise<{ rows: any[]; rowCount: number }> {
    this.statements.push({ text, params });
    return { rows: [], rowCount: this.rowCount };
  }
}

describe('EncryptedPgSessionRepository ownership fencing', () => {
  const ARN = 'arn:aws:ecs:eu-west-1:1:task/rdv-workers-dev/self';
  const make = (pg: RecordingPg) => new EncryptedPgSessionRepository(pg, new FakeKmsClient(), ARN);

  it('fences every write on worker_task_id = own task ARN', async () => {
    const pg = new RecordingPg();
    const repo = make(pg);
    await repo.save('t1', { creds: {} }, 'linked');
    await repo.saveAuthState('t1', { creds: {} });
    await repo.updateStatus('t1', 'connecting');
    await repo.updateStatus('t1', 'disconnected');
    await repo.updateQrCode('t1', 'qr');
    await repo.updatePairingCode('t1', 'CODE1234');
    await repo.clearAuthState('t1');
    for (const s of pg.statements) {
      expect(s.text).toContain('worker_task_id =');
      expect(s.text).not.toContain('INSERT');
      expect(s.params).toContain(ARN);
    }
  });

  it('reports a landed write as accepted (true)', async () => {
    const pg = new RecordingPg();
    const repo = make(pg);
    await expect(repo.saveAuthState('t1', { creds: {} })).resolves.toBe(true);
    await expect(repo.updateStatus('t1', 'linked')).resolves.toBe(true);
  });

  it('reports a fenced-out write (rowCount 0: the row records another task) as false', async () => {
    // The ghost-worker bug: a superseded-but-still-running task kept
    // re-persisting its in-memory registered creds AFTER the API wiped
    // them for a number-change relink, so the fresh worker loaded the old
    // registration and never minted a pairing code. With the fence, that
    // stale write matches no row and the caller learns it is superseded.
    const pg = new RecordingPg();
    pg.rowCount = 0;
    const repo = make(pg);
    await expect(repo.saveAuthState('t1', { creds: {} })).resolves.toBe(false);
    await expect(repo.updateStatus('t1', 'disconnected')).resolves.toBe(false);
    await expect(repo.updatePairingCode('t1', 'CODE1234')).resolves.toBe(false);
    await expect(repo.clearAuthState('t1')).resolves.toBe(false);
    // The heartbeat is fenced too, so a superseded worker cannot keep a
    // dead session looking alive - and, since a wedged task writes nothing
    // else, the failed beat is what retires it.
    await expect(repo.touch('t1')).resolves.toBe(false);
  });

  it('touch moves only last_seen_at, so a beat never disturbs the session state', async () => {
    const pg = new FakePg();
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await repo.save('tenant-1', { creds: { registered: true }, keys: {} }, 'linked');
    const before = pg.rows.get('tenant-1');
    const status = before?.status;
    const creds = before?.auth_state_enc;

    await expect(repo.touch('tenant-1')).resolves.toBe(true);

    const after = pg.rows.get('tenant-1');
    expect(after?.status).toBe(status);
    expect(after?.auth_state_enc).toBe(creds);
  });

  it('stays unfenced (historical upserts, always accepted) when no task ARN is known', async () => {
    const pg = new RecordingPg();
    pg.rowCount = 0; // even a 0 rowCount is not a fence rejection without an ARN
    const repo = new EncryptedPgSessionRepository(pg, new FakeKmsClient());
    await expect(repo.saveAuthState('t1', { creds: {} })).resolves.toBe(true);
    await expect(repo.updatePairingCode('t1', 'CODE1234')).resolves.toBe(true);
    expect(pg.statements.every((s) => !s.text.includes('worker_task_id ='))).toBe(true);
  });
});
