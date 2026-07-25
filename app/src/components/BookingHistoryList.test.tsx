import { render, screen } from '@testing-library/react-native';
import type { CustomerBooking } from '../api/customer';
import { BookingHistoryList } from './BookingHistoryList';

const BOOKINGS: CustomerBooking[] = [
  {
    booking_id: 'b1',
    service_name: 'Haircut',
    starts_at: '2026-03-01T10:00:00Z',
    ends_at: '2026-03-01T10:30:00Z',
    state: 'completed',
  },
  {
    booking_id: 'b2',
    service_name: null,
    starts_at: '2026-02-15T09:00:00Z',
    ends_at: '2026-02-15T09:30:00Z',
    state: 'no_show',
  },
];

describe('BookingHistoryList', () => {
  it('renders the empty-state message when bookings is empty', async () => {
    await render(<BookingHistoryList bookings={[]} />);

    expect(screen.getByText('No past visits yet')).toBeTruthy();
  });

  it('renders the service name with its real duration and falls back for a null name', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} />);

    // Duration is derived from the booking window (10:00 -> 10:30 = 30 min).
    expect(screen.getByText('Haircut · 30 min')).toBeTruthy();
    expect(screen.getByText('Unknown service · 30 min')).toBeTruthy();
  });

  it('renders bookings in the order given, without re-sorting', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} />);

    const serviceNames = [screen.getByText('Haircut · 30 min'), screen.getByText('Unknown service · 30 min')];
    expect(serviceNames[0]).toBeTruthy();
    expect(serviceNames[1]).toBeTruthy();

    const rendered = screen.toJSON();
    const rendered_string = JSON.stringify(rendered);
    expect(rendered_string.indexOf('Haircut')).toBeLessThan(rendered_string.indexOf('Unknown service'));
  });

  it('renders a recognizable state label for a booking', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} />);

    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText('No-show')).toBeTruthy();
  });
});
