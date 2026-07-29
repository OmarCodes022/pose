import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { PgConversationDirectory } from './directory.js';
import type { PgLike } from './session-store.js';

class FakePg implements PgLike {
  // A non-null value yields one row carrying both the phone number (for the
  // forward lookup) and a conversation id (for the reverse lookup); null yields
  // no rows, standing in for an unknown conversation / unknown number.
  constructor(private readonly phoneNumber: string | null) {}

  async query(_text: string, _params: unknown[]): Promise<{ rows: any[] }> {
    return this.phoneNumber ? { rows: [{ phone_number: this.phoneNumber, id: 'conv-1' }] } : { rows: [] };
  }
}

describe('PgConversationDirectory with a fake', () => {
  it('returns the customer phone number for a known conversation', async () => {
    const directory = new PgConversationDirectory(new FakePg('+33600000001'));
    expect(await directory.getCustomerPhoneNumber('t1', 'c1')).toBe('+33600000001');
  });

  it('throws for an unknown conversation', async () => {
    const directory = new PgConversationDirectory(new FakePg(null));
    await expect(directory.getCustomerPhoneNumber('t1', 'c1')).rejects.toThrow();
  });

  it('returns the conversation id for a known phone number (reverse lookup)', async () => {
    const directory = new PgConversationDirectory(new FakePg('+33600000001'));
    expect(await directory.getConversationIdForPhoneNumber('t1', '+33600000001')).toBe('conv-1');
  });

  it('returns null for a phone number posé does not know (never throws, never creates)', async () => {
    const directory = new PgConversationDirectory(new FakePg(null));
    expect(await directory.getConversationIdForPhoneNumber('t1', '+33699999999')).toBeNull();
  });
});

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!testDatabaseUrl)('PgConversationDirectory against a real postgres', () => {
  it('resolves the phone number through a real join', async () => {
    const client = new Client({ connectionString: testDatabaseUrl });
    await client.connect();
    try {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      const conversationId = randomUUID();
      await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
      await client.query(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone) " +
          "VALUES ($1, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
        [tenantId],
      );
      await client.query('INSERT INTO customers (id, tenant_id, phone_number) VALUES ($1, $2, $3)', [
        customerId,
        tenantId,
        '+33600000002',
      ]);
      await client.query(
        'INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES ($1, $2, $3, $4)',
        [conversationId, tenantId, customerId, 'fr'],
      );

      const directory = new PgConversationDirectory(client);
      const phoneNumber = await directory.getCustomerPhoneNumber(tenantId, conversationId);
      expect(phoneNumber).toBe('+33600000002');
    } finally {
      await client.end();
    }
  });

  it('resolves a phone number back to its conversation, and null for an unknown number', async () => {
    const client = new Client({ connectionString: testDatabaseUrl });
    await client.connect();
    try {
      const tenantId = randomUUID();
      const customerId = randomUUID();
      const conversationId = randomUUID();
      await client.query("SELECT set_config('app.tenant_id', $1, false)", [tenantId]);
      await client.query(
        "INSERT INTO tenants (id, business_name, languages, default_language, timezone) " +
          "VALUES ($1, 'Chez Test', '[\"fr\"]', 'fr', 'Europe/Paris')",
        [tenantId],
      );
      await client.query('INSERT INTO customers (id, tenant_id, phone_number) VALUES ($1, $2, $3)', [
        customerId,
        tenantId,
        '+33600000002',
      ]);
      await client.query(
        'INSERT INTO conversations (id, tenant_id, customer_id, active_language) VALUES ($1, $2, $3, $4)',
        [conversationId, tenantId, customerId, 'fr'],
      );

      const directory = new PgConversationDirectory(client);
      expect(await directory.getConversationIdForPhoneNumber(tenantId, '+33600000002')).toBe(conversationId);
      expect(await directory.getConversationIdForPhoneNumber(tenantId, '+33699999999')).toBeNull();
    } finally {
      await client.end();
    }
  });
});
