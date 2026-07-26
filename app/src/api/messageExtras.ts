import type { ApiClient } from './client';

// Matches services/api's message_action_routes.py exactly (B1 messaging
// extras). Both endpoints enqueue an outbound envelope and answer 202 with a
// small JSON ack, so the typed client's post<T> handles them directly.

// Add or replace our own reaction on a message. An empty emoji removes it.
export async function reactToMessage(
  client: ApiClient,
  conversationId: string,
  messageId: string,
  emoji: string,
): Promise<{ status: string; emoji: string }> {
  return client.post<{ status: string; emoji: string }>(
    `/conversations/${conversationId}/messages/${messageId}/react`,
    { emoji },
  );
}

// Forward a message's content to an E.164 phone number.
export async function forwardMessage(
  client: ApiClient,
  conversationId: string,
  messageId: string,
  toPhoneNumber: string,
): Promise<{ status: string; to_phone_number: string }> {
  return client.post<{ status: string; to_phone_number: string }>(
    `/conversations/${conversationId}/messages/${messageId}/forward`,
    { to_phone_number: toPhoneNumber },
  );
}
