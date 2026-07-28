import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchBookings } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import i18n from '../i18n';
import type { CalendarStackParamList } from '../navigation/types';
import { addDays, mondayOfWeek, toDateKey } from '../utils/week';
import { CalendarScreen } from './CalendarScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/bookings');

const Stack = createNativeStackNavigator<CalendarStackParamList>();

let activeQueryClient: QueryClient | undefined;

function BookingDetailRouteProbe({ route }: NativeStackScreenProps<CalendarStackParamList, 'BookingDetail'>) {
  return <Text>booking-detail:{route.params.bookingId}</Text>;
}

function NewBookingRouteProbe({ route }: NativeStackScreenProps<CalendarStackParamList, 'NewBooking'>) {
  return <Text>new-booking:{route.params.initialDate}</Text>;
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
  // i18n is a module-level singleton; always leave it back on English so a
  // language switch in one test never leaks into the next.
  void i18n.changeLanguage('en');
});

function renderCalendar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="CalendarList">
          <Stack.Screen name="CalendarList" component={CalendarScreen} />
          <Stack.Screen name="BookingDetail" component={BookingDetailRouteProbe} />
          <Stack.Screen name="NewBooking" component={NewBookingRouteProbe} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('CalendarScreen', () => {
  it('degrades awaiting blocks to tentative and hides the Awaiting legend while the AI is blocked', async () => {
    // Tenant has an address but zero active services -> blocked-AI gate on.
    (useApiClient as jest.Mock).mockReturnValue({
      get: jest.fn((path: string) => {
        if (path === '/tenant') return Promise.resolve({ business_name: 'Studio', addr_street: '12 rue', addr_city: 'Paris', app_locale: 'en' });
        if (path.startsWith('/services')) return Promise.resolve({ services: [] });
        return Promise.resolve({});
      }),
      post: jest.fn(),
      patch: jest.fn(),
    });
    const startsAt = new Date(Date.now() + 60 * 60 * 1000);
    const endsAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    (fetchBookings as jest.Mock).mockResolvedValue([
      {
        booking_id: 'b-awaiting',
        customer_id: 'cust1',
        customer_name: 'Jamal',
        service_id: 's1',
        service_name: 'Massage',
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        state: 'confirmation_pending_approval',
      },
    ]);

    renderCalendar();

    await waitFor(() => expect(screen.getByTestId('booking-b-awaiting')).toBeTruthy());
    // The would-be awaiting block renders as tentative (design section 10).
    expect(screen.getByTestId('booking-b-awaiting').props.accessibilityLabel).toBe('tentative');
    // And the legend no longer explains a state that cannot appear.
    expect(screen.queryByText(/Awaiting you/)).toBeNull();
    expect(screen.getByText(/Tentative/)).toBeTruthy();
  });

  it('renders bookings for the selected day', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([
      {
        booking_id: 'b1',
        customer_id: 'cust1',
        customer_name: 'Jamal',
        service_id: 's1',
        service_name: 'Haircut',
        starts_at: '2026-03-05T09:00:00Z',
        ends_at: '2026-03-05T09:30:00Z',
        state: 'confirmed',
      },
    ]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    expect(screen.getByText(/Haircut/)).toBeTruthy();
    expect(screen.getByLabelText('confirmed')).toBeTruthy();
  });

  it('shows the empty state when there are no bookings that day', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText('No bookings for this day.')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    (fetchBookings as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderCalendar();

    await waitFor(() => expect(screen.getByText('Could not load bookings.')).toBeTruthy());
  });

  it('navigates to Next day when the Next button is pressed, refetching bookings', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();

    await waitFor(() => expect(fetchBookings).toHaveBeenCalledTimes(1));
    const firstCallDate = (fetchBookings as jest.Mock).mock.calls[0][1];

    await act(async () => {
      fireEvent.press(screen.getByTestId('cal-next'));
    });

    await waitFor(() => expect(fetchBookings).toHaveBeenCalledTimes(2));
    const secondCallDate = (fetchBookings as jest.Mock).mock.calls[1][1];
    expect(secondCallDate).not.toBe(firstCallDate);
  });

  it('tapping a booking row navigates to its detail screen', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([
      {
        booking_id: 'b1',
        customer_id: 'cust1',
        customer_name: 'Jamal',
        service_id: 's1',
        service_name: 'Haircut',
        starts_at: '2026-03-05T09:00:00Z',
        ends_at: '2026-03-05T09:30:00Z',
        state: 'confirmed',
      },
    ]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByTestId('booking-b1')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('booking-b1'));
    });

    await waitFor(() => expect(screen.getByText('booking-detail:b1')).toBeTruthy());
  });

  it('tapping New booking navigates to the new-booking screen with the selected date', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText('New booking')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('New booking'));
    });

    await waitFor(() => expect(screen.getByText(/new-booking:/)).toBeTruthy());
  });

  it('tapping Week switches to a week range fetch, and Next/Prev jump by 7 days', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();
    await waitFor(() => expect(fetchBookings).toHaveBeenCalledTimes(1));
    const [, dayFrom, dayTo] = (fetchBookings as jest.Mock).mock.calls[0];
    expect(dayFrom).toBe(dayTo); // day view: a single-day range

    await act(async () => {
      fireEvent.press(screen.getByText('Week'));
    });
    await waitFor(() => expect(fetchBookings).toHaveBeenCalledTimes(2));
    const [, weekFrom, weekTo] = (fetchBookings as jest.Mock).mock.calls[1];
    expect(weekFrom).not.toBe(weekTo); // week view: a 7-day range

    await act(async () => {
      fireEvent.press(screen.getByTestId('cal-next'));
    });
    await waitFor(() => expect(fetchBookings).toHaveBeenCalledTimes(3));
    const [, nextWeekFrom] = (fetchBookings as jest.Mock).mock.calls[2];
    expect(nextWeekFrom).not.toBe(weekFrom);
  });

  it('shows only the three prototype legend rows when nothing on screen is cancelled', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText(/^Confirmed - /)).toBeTruthy());
    expect(screen.getByText(/^Tentative - /)).toBeTruthy();
    expect(screen.getByText(/^Awaiting you - /)).toBeTruthy();
    expect(screen.queryByText(/^Cancelled - /)).toBeNull();
  });

  it('adds the cancelled legend row when a cancelled block is on screen', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([
      {
        booking_id: 'b9',
        customer_id: 'cust1',
        customer_name: 'Marco',
        service_id: 's1',
        service_name: 'Haircut',
        starts_at: '2026-03-05T09:00:00Z',
        ends_at: '2026-03-05T09:30:00Z',
        state: 'cancelled',
      },
    ]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText(/^Cancelled - /)).toBeTruthy());
  });

  it('tapping a day header in week view switches to day view for that date', async () => {
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    // Compute the same date the component would, rather than
    // hardcoding a date that may fall outside whatever week the
    // screen renders when the test actually runs.
    const wednesdayOfThisWeek = addDays(mondayOfWeek(toDateKey(new Date())), 2);

    await renderCalendar();
    await act(async () => {
      fireEvent.press(screen.getByText('Week'));
    });
    await waitFor(() => expect(screen.getByTestId(`week-day-${wednesdayOfThisWeek}`)).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId(`week-day-${wednesdayOfThisWeek}`));
    });

    // Back in day view: the week header grid is gone, and the range
    // fetch collapses to a single day for the tapped date.
    await waitFor(() => expect(screen.queryByTestId(`week-day-${wednesdayOfThisWeek}`)).toBeNull());
    const calls = (fetchBookings as jest.Mock).mock.calls;
    const [, dayFrom, dayTo] = calls[calls.length - 1];
    expect(dayFrom).toBe(wednesdayOfThisWeek);
    expect(dayTo).toBe(wednesdayOfThisWeek);
  });

  it('renders in French with no English fallback leakage', async () => {
    await i18n.changeLanguage('fr');
    (fetchBookings as jest.Mock).mockResolvedValue([]);

    await renderCalendar();

    await waitFor(() => expect(screen.getByText('Agenda')).toBeTruthy());
    expect(screen.getByText('Jour')).toBeTruthy();
    expect(screen.getByText('Semaine')).toBeTruthy();
    expect(screen.getByText('Nouveau RDV')).toBeTruthy();
    expect(screen.getByText('Ce que signifient les couleurs')).toBeTruthy();
    expect(screen.getByText(/^Confirmé - /)).toBeTruthy();
    expect(screen.getByText(/^Provisoire - /)).toBeTruthy();
    expect(screen.getByText(/^En attente - /)).toBeTruthy();
    // The empty-day message depends on the separate bookings query, which
    // can resolve after the header/legend above - wait for it on its own.
    await waitFor(() => expect(screen.getByText('Aucun rendez-vous ce jour-là.')).toBeTruthy());
    // No stray English strings from a missing fr key.
    expect(screen.queryByText('Calendar')).toBeNull();
    expect(screen.queryByText('New booking')).toBeNull();
    expect(screen.queryByText('What the colours mean')).toBeNull();
    expect(screen.queryByText('No bookings for this day.')).toBeNull();
  });
});
