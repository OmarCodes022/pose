/**
 * Baileys worker entrypoint. Real session linking, SQS wiring
 * (inbound-queue producer, outbound-queue consumer), typing/delay
 * dispatch (§9.3), and ban detection (§9.4) are Phase 1 per the
 * roadmap (§15) - this stub only exists so the service has a runnable
 * entrypoint once that work lands.
 */
export type { Transport, OutboundMessage, InboundMessage, ConnectionEvent, ConnectionState } from './transport.js';

function main(): void {
  console.log('baileys-worker: not implemented yet (Phase 1)');
}

main();
