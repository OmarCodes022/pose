/**
 * conversationId -> customer phone number lookup. The Transport
 * interface (transport.ts, SPEC.md section 9.5) deliberately stays in
 * terms of conversationId, not phone numbers - WhatsApp is Baileys'
 * own concern. BaileysTransport is what needs an actual JID to send
 * to, so it resolves the phone number itself through this directory
 * rather than the interface leaking a WhatsApp-specific detail.
 */
import type { PgLike } from './session-store.js';

export interface ConversationDirectory {
  getCustomerPhoneNumber(tenantId: string, conversationId: string): Promise<string>;
  // Reverse of the above, for the phone -> app read sync: the customer's most
  // recent conversation for a phone number, or null when posé does not know
  // that number. Returning null (never creating) is deliberate - a chat the
  // provider reads on their phone that was never a posé customer has no unread
  // badge to clear, and must not spawn a conversation the way inbound does.
  getConversationIdForPhoneNumber(tenantId: string, phoneNumber: string): Promise<string | null>;
}

export class PgConversationDirectory implements ConversationDirectory {
  constructor(private readonly pool: PgLike) {}

  async getCustomerPhoneNumber(tenantId: string, conversationId: string): Promise<string> {
    const result = await this.pool.query(
      'SELECT c.phone_number FROM conversations conv ' +
        'JOIN customers c ON c.id = conv.customer_id AND c.tenant_id = conv.tenant_id ' +
        'WHERE conv.tenant_id = $1 AND conv.id = $2',
      [tenantId, conversationId],
    );
    const row = result.rows[0];
    if (!row) throw new Error(`no conversation ${conversationId} for tenant ${tenantId}`);
    return row.phone_number as string;
  }

  async getConversationIdForPhoneNumber(tenantId: string, phoneNumber: string): Promise<string | null> {
    // Mirrors resolve_conversation's "most recent conversation for this
    // customer" ordering (agent_runner/inbound.py), so the read sync clears the
    // same conversation the inbound path would have bumped. No get-or-create:
    // an unknown number simply returns null and the read is ignored.
    const result = await this.pool.query(
      'SELECT conv.id FROM conversations conv ' +
        'JOIN customers c ON c.id = conv.customer_id AND c.tenant_id = conv.tenant_id ' +
        'WHERE conv.tenant_id = $1 AND c.phone_number = $2 ' +
        'ORDER BY conv.last_message_at DESC NULLS LAST, conv.created_at DESC LIMIT 1',
      [tenantId, phoneNumber],
    );
    const row = result.rows[0];
    return row ? (row.id as string) : null;
  }
}
