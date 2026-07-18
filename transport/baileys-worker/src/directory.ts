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
}
