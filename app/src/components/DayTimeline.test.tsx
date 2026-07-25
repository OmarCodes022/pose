import { fireEvent, render, screen } from '@testing-library/react-native';
import type { BookingSummary } from '../api/bookings';
import { DayTimeline } from './DayTimeline';

function booking(overrides: Partial<BookingSummary> & Pick<BookingSummary, 'booking_id' | 'starts_at' | 'ends_at'>): BookingSummary {
  return {
    customer_id: 'cust1',
    customer_name: 'Jamal',
    service_id: 's1',
    service_name: 'Haircut',
    state: 'confirmed',
    ...overrides,
  };
}

describe('DayTimeline', () => {
  it('renders a booking with its customer, service and state', async () => {
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' })]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByTestId('booking-b1')).toBeTruthy();
    expect(screen.getByText('Jamal')).toBeTruthy();
    expect(screen.getByLabelText('confirmed')).toBeTruthy();
  });

  it('shows the empty state when there are no bookings', async () => {
    await render(<DayTimeline bookings={[]} onPressBooking={jest.fn()} />);

    expect(screen.getByText('No bookings for this day.')).toBeTruthy();
  });

  it('renders overlapping bookings as separate elements without dropping either', async () => {
    await render(
      <DayTimeline
        bookings={[
          booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00', customer_name: 'Jamal' }),
          booking({ booking_id: 'b2', starts_at: '2026-03-05T09:15:00', ends_at: '2026-03-05T09:45:00', customer_name: 'Sofia' }),
        ]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByTestId('booking-b1')).toBeTruthy();
    expect(screen.getByTestId('booking-b2')).toBeTruthy();
    expect(screen.getByText('Jamal')).toBeTruthy();
    expect(screen.getByText('Sofia')).toBeTruthy();
  });

  it('calls onPressBooking with the booking id when tapped', async () => {
    const onPressBooking = jest.fn();
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' })]}
        onPressBooking={onPressBooking}
      />,
    );

    fireEvent.press(screen.getByTestId('booking-b1'));

    expect(onPressBooking).toHaveBeenCalledWith('b1');
  });

  it('labels a tentative booking distinctly from confirmed', async () => {
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00', state: 'tentative' })]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('tentative')).toBeTruthy();
  });

  it('renders an awaiting booking with its pulsing status dot', async () => {
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00', state: 'awaiting' })]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('awaiting')).toBeTruthy();
  });
});
