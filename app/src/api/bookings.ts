import type { ApiClient } from './client';

// Matches services/api's booking_routes.py exactly.
export interface BookingSummary {
  booking_id: string;
  customer_id: string;
  customer_name: string | null;
  service_id: string;
  service_name: string | null;
  starts_at: string;
  ends_at: string;
  state: string;
}

export interface BookingStateHistoryEntry {
  state: string;
  at: string;
  actor: string;
}

export interface BookingDetail extends BookingSummary {
  state_history: BookingStateHistoryEntry[];
  conversation_id: string | null;
}

export interface CreateBookingInput {
  customer_id: string;
  service_id: string;
  starts_at: string;
}

export interface UpdateBookingInput {
  starts_at?: string;
  // A provider may cancel or confirm a booking manually (matches
  // /bookings/{id} PATCH's allowed manual states).
  state?: 'cancelled_manual' | 'confirmed';
}

export async function fetchBookings(client: ApiClient, dateFrom: string, dateTo: string): Promise<BookingSummary[]> {
  const { bookings } = await client.get<{ bookings: BookingSummary[] }>(
    `/bookings?date_from=${dateFrom}&date_to=${dateTo}`,
  );
  return bookings;
}

export async function fetchBookingDetail(client: ApiClient, bookingId: string): Promise<BookingDetail> {
  return client.get<BookingDetail>(`/bookings/${bookingId}`);
}

export async function createBooking(client: ApiClient, input: CreateBookingInput): Promise<BookingDetail> {
  return client.post<BookingDetail>('/bookings', input);
}

export async function updateBooking(
  client: ApiClient,
  bookingId: string,
  input: UpdateBookingInput,
): Promise<BookingDetail> {
  return client.patch<BookingDetail>(`/bookings/${bookingId}`, input);
}
