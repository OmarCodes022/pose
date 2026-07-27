import { fireEvent, render, screen } from '@testing-library/react-native';
import type { BookingSummary } from '../api/bookings';
import { DayTimeline } from './DayTimeline';

// Hold-state bookings (tentative/awaiting) must sit in the future:
// past slots deliberately degrade to the muted cancelled bucket.
const FUTURE_START = '2036-03-05T09:00:00';
const FUTURE_END = '2036-03-05T09:30:00';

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

  it('labels a future tentative booking distinctly from confirmed', async () => {
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: FUTURE_START, ends_at: FUTURE_END, state: 'tentative' })]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('tentative')).toBeTruthy();
  });

  it('renders a future awaiting-approval booking with its pulsing status dot', async () => {
    await render(
      <DayTimeline
        bookings={[
          booking({ booking_id: 'b1', starts_at: FUTURE_START, ends_at: FUTURE_END, state: 'confirmation_pending_approval' }),
        ]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('awaiting')).toBeTruthy();
  });

  it('maps the raw client-hold states onto the tentative bucket', async () => {
    await render(
      <DayTimeline
        bookings={[
          booking({ booking_id: 'b1', starts_at: FUTURE_START, ends_at: FUTURE_END, state: 'awaiting_customer_confirmation' }),
        ]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('tentative')).toBeTruthy();
  });

  it('never renders a past slot as tentative or awaiting (hard rule): both degrade to cancelled', async () => {
    await render(
      <DayTimeline
        bookings={[
          booking({ booking_id: 'b1', starts_at: '2020-03-05T09:00:00', ends_at: '2020-03-05T09:30:00', state: 'tentative' }),
          booking({
            booking_id: 'b2',
            starts_at: '2020-03-05T11:00:00',
            ends_at: '2020-03-05T11:30:00',
            state: 'confirmation_pending_approval',
          }),
        ]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText('tentative')).toBeNull();
    expect(screen.queryByLabelText('awaiting')).toBeNull();
    expect(screen.getAllByLabelText('cancelled')).toHaveLength(2);
  });

  it('renders a cancelled booking as the muted cancelled block', async () => {
    await render(
      <DayTimeline
        bookings={[booking({ booking_id: 'b1', starts_at: FUTURE_START, ends_at: FUTURE_END, state: 'cancelled_manual' })]}
        onPressBooking={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('cancelled')).toBeTruthy();
  });
});
