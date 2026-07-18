import {
  fetchBookings,
  fetchBookingDetail,
  createBooking,
  updateBooking,
  type BookingSummary,
  type BookingDetail,
} from './bookings';
import type { ApiClient } from './client';

describe('fetchBookings', () => {
  it('fetches bookings in a date range and unwraps the envelope', async () => {
    const bookings: BookingSummary[] = [
      {
        booking_id: 'b1',
        customer_id: 'cust1',
        customer_name: 'Jamal',
        service_id: 'svc1',
        service_name: 'Haircut',
        starts_at: '2026-01-05T10:00:00+00:00',
        ends_at: '2026-01-05T10:30:00+00:00',
        state: 'confirmed',
      },
    ];
    const client: ApiClient = {
      get: jest.fn().mockResolvedValue({ bookings }),
      post: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await fetchBookings(client, '2026-01-01', '2026-01-31');

    expect(result).toEqual(bookings);
    expect(client.get).toHaveBeenCalledWith('/bookings?date_from=2026-01-01&date_to=2026-01-31');
  });

  it('returns an empty array when there are no bookings', async () => {
    const client: ApiClient = {
      get: jest.fn().mockResolvedValue({ bookings: [] }),
      post: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    };

    const result = await fetchBookings(client, '2026-02-01', '2026-02-28');

    expect(result).toEqual([]);
    expect(client.get).toHaveBeenCalledWith('/bookings?date_from=2026-02-01&date_to=2026-02-28');
  });
});

describe('fetchBookingDetail', () => {
  it('fetches a single booking with state history', async () => {
    const detail: BookingDetail = {
      booking_id: 'b1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      service_id: 'svc1',
      service_name: 'Haircut',
      starts_at: '2026-01-05T10:00:00+00:00',
      ends_at: '2026-01-05T10:30:00+00:00',
      state: 'confirmed',
      state_history: [{ state: 'confirmed', at: '2026-01-05T09:00:00+00:00', actor: 'provider' }],
      conversation_id: 'conv1',
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchBookingDetail(client, 'b1');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/bookings/b1');
  });

  it('fetches a booking with null customer/service names and no conversation', async () => {
    const detail: BookingDetail = {
      booking_id: 'b2',
      customer_id: 'cust2',
      customer_name: null,
      service_id: 'svc2',
      service_name: null,
      starts_at: '2026-01-06T10:00:00+00:00',
      ends_at: '2026-01-06T10:30:00+00:00',
      state: 'tentative',
      state_history: [],
      conversation_id: null,
    };
    const client: ApiClient = { get: jest.fn().mockResolvedValue(detail), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };

    const result = await fetchBookingDetail(client, 'b2');

    expect(result).toEqual(detail);
    expect(client.get).toHaveBeenCalledWith('/bookings/b2');
  });
});

describe('createBooking', () => {
  it('posts the new booking input and returns the created booking', async () => {
    const detail: BookingDetail = {
      booking_id: 'b3',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      service_id: 'svc1',
      service_name: 'Haircut',
      starts_at: '2026-01-07T10:00:00+00:00',
      ends_at: '2026-01-07T10:30:00+00:00',
      state: 'tentative',
      state_history: [{ state: 'tentative', at: '2026-01-07T09:00:00+00:00', actor: 'customer' }],
      conversation_id: 'conv2',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn().mockResolvedValue(detail), patch: jest.fn(), delete: jest.fn() };
    const input = { customer_id: 'cust1', service_id: 'svc1', starts_at: '2026-01-07T10:00:00+00:00' };

    const result = await createBooking(client, input);

    expect(client.post).toHaveBeenCalledWith('/bookings', input);
    expect(result).toEqual(detail);
  });
});

describe('updateBooking', () => {
  it('patches starts_at to reschedule and returns the updated booking', async () => {
    const detail: BookingDetail = {
      booking_id: 'b1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      service_id: 'svc1',
      service_name: 'Haircut',
      starts_at: '2026-01-08T12:00:00+00:00',
      ends_at: '2026-01-08T12:30:00+00:00',
      state: 'confirmed',
      state_history: [{ state: 'confirmed', at: '2026-01-05T09:00:00+00:00', actor: 'provider' }],
      conversation_id: 'conv1',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(detail), delete: jest.fn() };

    const result = await updateBooking(client, 'b1', { starts_at: '2026-01-08T12:00:00+00:00' });

    expect(client.patch).toHaveBeenCalledWith('/bookings/b1', { starts_at: '2026-01-08T12:00:00+00:00' });
    expect(result).toEqual(detail);
  });

  it('patches state to cancel the booking', async () => {
    const detail: BookingDetail = {
      booking_id: 'b1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      service_id: 'svc1',
      service_name: 'Haircut',
      starts_at: '2026-01-05T10:00:00+00:00',
      ends_at: '2026-01-05T10:30:00+00:00',
      state: 'cancelled_manual',
      state_history: [
        { state: 'confirmed', at: '2026-01-05T09:00:00+00:00', actor: 'provider' },
        { state: 'cancelled_manual', at: '2026-01-05T11:00:00+00:00', actor: 'provider' },
      ],
      conversation_id: 'conv1',
    };
    const client: ApiClient = { get: jest.fn(), post: jest.fn(), patch: jest.fn().mockResolvedValue(detail), delete: jest.fn() };

    const result = await updateBooking(client, 'b1', { state: 'cancelled_manual' });

    expect(client.patch).toHaveBeenCalledWith('/bookings/b1', { state: 'cancelled_manual' });
    expect(result).toEqual(detail);
  });
});
