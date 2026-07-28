import { render, screen } from '@testing-library/react-native';
import type { CustomerBooking } from '../api/customer';
import { BookingHistoryList } from './BookingHistoryList';

const CURRENT_ADDRESS = '12 rue des Lilas, 75011 Paris';

const BOOKINGS: CustomerBooking[] = [
  {
    booking_id: 'b1',
    service_name: 'Haircut',
    starts_at: '2026-03-01T10:00:00Z',
    ends_at: '2026-03-01T10:30:00Z',
    state: 'completed',
    price_min: 70,
    price_max: 70,
    addr: null,
  },
  {
    booking_id: 'b2',
    service_name: null,
    starts_at: '2026-02-15T09:00:00Z',
    ends_at: '2026-02-15T09:30:00Z',
    state: 'no_show',
    price_min: 80,
    price_max: 80,
    addr: null,
  },
];

describe('BookingHistoryList', () => {
  it('renders the empty-state message when bookings is empty', async () => {
    await render(<BookingHistoryList bookings={[]} currentAddress={CURRENT_ADDRESS} />);

    expect(screen.getByText('No past visits yet')).toBeTruthy();
  });

  it('renders the service name with its real duration and falls back for a null name', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} currentAddress={CURRENT_ADDRESS} />);

    // Duration is derived from the booking window (10:00 -> 10:30 = 30 min).
    expect(screen.getByText('Haircut · 30 min')).toBeTruthy();
    expect(screen.getByText('Unknown service · 30 min')).toBeTruthy();
  });

  it('renders bookings in the order given, without re-sorting', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} currentAddress={CURRENT_ADDRESS} />);

    const serviceNames = [screen.getByText('Haircut · 30 min'), screen.getByText('Unknown service · 30 min')];
    expect(serviceNames[0]).toBeTruthy();
    expect(serviceNames[1]).toBeTruthy();

    const rendered = screen.toJSON();
    const rendered_string = JSON.stringify(rendered);
    expect(rendered_string.indexOf('Haircut')).toBeLessThan(rendered_string.indexOf('Unknown service'));
  });

  it('renders a recognizable state label for a booking', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} currentAddress={CURRENT_ADDRESS} />);

    expect(screen.getByText('Completed')).toBeTruthy();
    expect(screen.getByText('No-show')).toBeTruthy();
  });

  it('shows the price for completed visits and a dash for no-shows', async () => {
    await render(<BookingHistoryList bookings={BOOKINGS} currentAddress={CURRENT_ADDRESS} />);

    // Done visit: real price. No-show: no money changed hands.
    expect(screen.getByText('70 €')).toBeTruthy();
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.queryByText('80 €')).toBeNull();
  });

  it('renders a price range when min and max differ', async () => {
    await render(
      <BookingHistoryList
        currentAddress={CURRENT_ADDRESS}
        bookings={[
          {
            booking_id: 'b3',
            service_name: 'Duo',
            starts_at: '2026-03-01T10:00:00Z',
            ends_at: '2026-03-01T11:00:00Z',
            state: 'completed',
            price_min: 130,
            price_max: 160,
            addr: null,
          },
        ]}
      />,
    );

    expect(screen.getByText('130–160 €')).toBeTruthy();
  });

  it('shows a dash when the API returns no price', async () => {
    await render(
      <BookingHistoryList
        currentAddress={CURRENT_ADDRESS}
        bookings={[
          {
            booking_id: 'b4',
            service_name: 'Haircut',
            starts_at: '2026-03-01T10:00:00Z',
            ends_at: '2026-03-01T10:30:00Z',
            state: 'completed',
            addr: null,
          },
        ]}
      />,
    );

    expect(screen.getByText('–')).toBeTruthy();
  });

  it('labels raw backend states through the shared buckets: future holds are Upcoming, expired is Cancelled', async () => {
    await render(
      <BookingHistoryList
        currentAddress={CURRENT_ADDRESS}
        bookings={[
          {
            booking_id: 'b5',
            service_name: 'Massage',
            starts_at: '2036-03-01T10:00:00Z',
            ends_at: '2036-03-01T11:00:00Z',
            state: 'awaiting_customer_confirmation',
            price_min: 70,
            price_max: 70,
            addr: null,
          },
          {
            booking_id: 'b6',
            service_name: 'Massage',
            starts_at: '2026-01-01T10:00:00Z',
            ends_at: '2026-01-01T11:00:00Z',
            state: 'expired',
            price_min: 70,
            price_max: 70,
            addr: null,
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
        currentAddress={CURRENT_ADDRESS}
        bookings={[
          {
            booking_id: 'b7',
            service_name: 'Massage',
            starts_at: '2020-01-01T10:00:00Z',
            ends_at: '2020-01-01T11:00:00Z',
            state: 'tentative',
            price_min: 70,
            price_max: 70,
            addr: null,
          },
        ]}
      />,
    );

    expect(screen.queryByText('Upcoming')).toBeNull();
    expect(screen.getByText('Cancelled')).toBeTruthy();
  });

  describe('address row (ADDRESS_CHANGE.md section 7)', () => {
    function booking(overrides: Partial<CustomerBooking> = {}): CustomerBooking {
      return {
        booking_id: 'b1',
        service_name: 'Haircut',
        starts_at: '2026-03-01T10:00:00Z',
        ends_at: '2026-03-01T10:30:00Z',
        state: 'completed',
        price_min: 70,
        price_max: 70,
        addr: null,
        ...overrides,
      };
    }

    it('renders the CURRENT studio address with no chip when the booking has no addr snapshot', async () => {
      await render(<BookingHistoryList bookings={[booking({ addr: null })]} currentAddress={CURRENT_ADDRESS} />);

      expect(screen.getByText(CURRENT_ADDRESS)).toBeTruthy();
      expect(screen.queryByText('Previous')).toBeNull();
    });

    it('shows the "—" fallback when the booking has no snapshot and the studio currently has no address', async () => {
      await render(<BookingHistoryList bookings={[booking({ addr: null })]} currentAddress="" />);

      expect(screen.getByText('—')).toBeTruthy();
    });

    it('renders the snapshot with the PREVIOUS chip when it differs from the current studio address', async () => {
      await render(
        <BookingHistoryList bookings={[booking({ addr: '5 rue Oberkampf, 75011 Paris' })]} currentAddress={CURRENT_ADDRESS} />,
      );

      expect(screen.getByText('5 rue Oberkampf, 75011 Paris')).toBeTruthy();
      expect(screen.getByText('Previous')).toBeTruthy();
    });

    it('renders the snapshot WITHOUT the PREVIOUS chip when it matches the current studio address', async () => {
      await render(<BookingHistoryList bookings={[booking({ addr: CURRENT_ADDRESS })]} currentAddress={CURRENT_ADDRESS} />);

      // The address text still appears (once), but the studio has not
      // actually moved, so no PREVIOUS badge.
      expect(screen.getByText(CURRENT_ADDRESS)).toBeTruthy();
      expect(screen.queryByText('Previous')).toBeNull();
    });
  });
});
