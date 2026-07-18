import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { EncryptedPgSessionRepository, type KmsClient, type PgLike } from './session-store.js';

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
  rows = new Map<string, { auth_state_enc: Buffer; status: string }>();

  async query(text: string, params: unknown[]): Promise<{ rows: any[] }> {
    if (text.startsWith('INSERT INTO wa_sessions')) {
      const [tenantId, encrypted, status] = params as [string, Buffer, string];
      this.rows.set(tenantId, { auth_state_enc: encrypted, status });
      return { rows: [] };
    }
    if (text.startsWith('SELECT auth_state_enc')) {
      const [tenantId] = params as [string];
      const row = this.rows.get(tenantId);
      return { rows: row ? [{ auth_state_enc: row.auth_state_enc }] : [] };
    }
    if (text.startsWith('UPDATE wa_sessions')) {
      const [status, tenantId] = params as [string, string];
      const existing = this.rows.get(tenantId);
      if (existing) existing.status = status;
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
});
