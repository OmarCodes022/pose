import { fireEvent, render, screen } from '@testing-library/react-native';
import type { BookingSummary } from '../api/bookings';
import { WeekTimeline } from './WeekTimeline';

const WEEK_DATES = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08'];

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

describe('WeekTimeline', () => {
  it('renders all 7 day headers', async () => {
    await render(
      <WeekTimeline weekDates={WEEK_DATES} bookingsByDate={{}} todayDate="2026-03-05" onPressBooking={jest.fn()} onPressDay={jest.fn()} />,
    );

    for (const date of WEEK_DATES) {
      expect(screen.getByTestId(`week-day-${date}`)).toBeTruthy();
    }
  });

  it('renders a booking on the correct day column', async () => {
    await render(
      <WeekTimeline
        weekDates={WEEK_DATES}
        bookingsByDate={{
          '2026-03-05': [booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' })],
        }}
        todayDate="2026-03-05"
        onPressBooking={jest.fn()}
        onPressDay={jest.fn()}
      />,
    );

    expect(screen.getByTestId('booking-b1')).toBeTruthy();
  });

  it('calls onPressBooking with the booking id when a booking chip is tapped', async () => {
    const onPressBooking = jest.fn();
    await render(
      <WeekTimeline
        weekDates={WEEK_DATES}
        bookingsByDate={{
          '2026-03-05': [booking({ booking_id: 'b1', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00' })],
        }}
        todayDate="2026-03-05"
        onPressBooking={onPressBooking}
        onPressDay={jest.fn()}
      />,
    );

    fireEvent.press(screen.getByTestId('booking-b1'));

    expect(onPressBooking).toHaveBeenCalledWith('b1');
  });

  it('calls onPressDay with the date key when a day header is tapped', async () => {
    const onPressDay = jest.fn();
    await render(
      <WeekTimeline weekDates={WEEK_DATES} bookingsByDate={{}} todayDate="2026-03-05" onPressBooking={jest.fn()} onPressDay={onPressDay} />,
    );

    fireEvent.press(screen.getByTestId('week-day-2026-03-06'));

    expect(onPressDay).toHaveBeenCalledWith('2026-03-06');
  });

  it('shows Closed for a day with no bookings', async () => {
    await render(
      <WeekTimeline weekDates={WEEK_DATES} bookingsByDate={{}} todayDate="2026-03-05" onPressBooking={jest.fn()} onPressDay={jest.fn()} />,
    );

    expect(screen.getAllByText('Closed')).toHaveLength(7);
  });

  it('degrades a past hold chip to the muted cancelled bucket (hard rule)', async () => {
    await render(
      <WeekTimeline
        weekDates={WEEK_DATES}
        bookingsByDate={{
          '2026-03-05': [
            booking({ booking_id: 'past', starts_at: '2026-03-05T09:00:00', ends_at: '2026-03-05T09:30:00', state: 'tentative' }),
          ],
          '2026-03-06': [
            booking({ booking_id: 'future', starts_at: '2036-03-06T09:00:00', ends_at: '2036-03-06T09:30:00', state: 'tentative' }),
          ],
        }}
        todayDate="2026-03-05"
        onPressBooking={jest.fn()}
        onPressDay={jest.fn()}
      />,
    );

    expect(screen.getByLabelText('cancelled')).toBeTruthy();
    expect(screen.getByLabelText('tentative')).toBeTruthy();
  });
});
