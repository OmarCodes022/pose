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
    price_min: 70,
    price_max: 70,
  },
  {
    booking_id: 'b2',
    service_name: null,
    starts_at: '2026-02-15T09:00:00Z',
    ends_at: '2026-02-15T09:30:00Z',
    state: 'no_show',
    price_min: 80,
    price_max: 80,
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

  it('shows the price for completed visits and a dash for no-shows', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} />);

    // Done visit: real price. No-show: no money changed hands.
    expect(screen.getByText('70 €')).toBeTruthy();
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.queryByText('80 €')).toBeNull();
  });

  it('renders a price range when min and max differ', async () => {
    await render(
      <BookingHistoryList
        bookings={[
          {
            booking_id: 'b3',
            service_name: 'Duo',
            starts_at: '2026-03-01T10:00:00Z',
            ends_at: '2026-03-01T11:00:00Z',
            state: 'completed',
            price_min: 130,
            price_max: 160,
          },
        ]}
      />,
    );

    expect(screen.getByText('130–160 €')).toBeTruthy();
  });

  it('shows a dash when the API returns no price', async () => {
    await render(
      <BookingHistoryList
        bookings={[
          {
            booking_id: 'b4',
            service_name: 'Haircut',
            starts_at: '2026-03-01T10:00:00Z',
            ends_at: '2026-03-01T10:30:00Z',
            state: 'completed',
          },
        ]}
      />,
    );

    expect(screen.getByText('–')).toBeTruthy();
  });

  it('labels raw backend states through the shared buckets: future holds are Upcoming, expired is Cancelled', async () => {
    await render(
      <BookingHistoryList
        bookings={[
          {
            booking_id: 'b5',
            service_name: 'Massage',
            starts_at: '2036-03-01T10:00:00Z',
            ends_at: '2036-03-01T11:00:00Z',
            state: 'awaiting_customer_confirmation',
            price_min: 70,
            price_max: 70,
          },
          {
            booking_id: 'b6',
            service_name: 'Massage',
            starts_at: '2026-01-01T10:00:00Z',
            ends_at: '2026-01-01T11:00:00Z',
            state: 'expired',
            price_min: 70,
            price_max: 70,
          },
        ]}
      />,
    );

    expect(screen.getByText('Upcoming')).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });

  it('never labels a past hold Upcoming: it degrades to Cancelled (hard rule)', async () => {
    await render(
      <BookingHistoryList
        bookings={[
          {
            booking_id: 'b7',
            service_name: 'Massage',
            starts_at: '2020-01-01T10:00:00Z',
            ends_at: '2020-01-01T11:00:00Z',
            state: 'tentative',
            price_min: 70,
            price_max: 70,
          },
        ]}
      />,
    );

    expect(screen.queryByText('Upcoming')).toBeNull();
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });
});
