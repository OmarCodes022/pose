import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator, type BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchBookingDetail, updateBooking, type BookingDetail } from '../api/bookings';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';
import { BookingDetailScreen } from './BookingDetailScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/bookings');
jest.mock('../api/tenant');

const CalendarStack = createNativeStackNavigator<CalendarStackParamList>();
const Tab = createBottomTabNavigator<RootTabParamList>();

let activeQueryClient: QueryClient | undefined;

function CustomerSheetRouteProbe({ route }: NativeStackScreenProps<CalendarStackParamList, 'CustomerSheet'>) {
  return (
    <Text>
      customer-sheet:{route.params.customerId}/{route.params.customerName}
    </Text>
  );
}

function NewBookingRouteProbe({ route }: NativeStackScreenProps<CalendarStackParamList, 'NewBooking'>) {
  return <Text>new-booking:{route.params.initialDate}</Text>;
}

function CalendarStackNavigator() {
  return (
    <CalendarStack.Navigator initialRouteName="BookingDetail">
      <CalendarStack.Screen name="BookingDetail" component={BookingDetailScreen} initialParams={{ bookingId: 'b1' }} />
      <CalendarStack.Screen name="CustomerSheet" component={CustomerSheetRouteProbe} />
      <CalendarStack.Screen name="NewBooking" component={NewBookingRouteProbe} />
    </CalendarStack.Navigator>
  );
}

function InboxRouteProbe({ route }: BottomTabScreenProps<RootTabParamList, 'InboxStack'>) {
  const params = route.params as { screen?: string; params?: { conversationId: string; customerName: string } } | undefined;
  return (
    <Text>
      inbox-conversation:{params?.params?.conversationId}/{params?.params?.customerName}
    </Text>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn() });
  // Default: a complete studio address (not the blocked-AI gap under test
  // elsewhere), so aiBlocked stays false exactly as it did before the
  // tenant query existed - the status-label tests below depend on that.
  (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: '12 rue des Lilas', addr_city: 'Paris', addr_zip: '75011' });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderBookingDetail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Tab.Navigator>
          <Tab.Screen name="Calendar" component={CalendarStackNavigator} />
          <Tab.Screen name="InboxStack" component={InboxRouteProbe} />
        </Tab.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

function baseBooking(overrides: Partial<BookingDetail> = {}): BookingDetail {
  return {
    booking_id: 'b1',
    customer_id: 'cust1',
    customer_name: 'Jamal',
    service_id: 's1',
    service_name: 'Haircut',
    starts_at: '2026-03-05T09:00:00Z',
    ends_at: '2026-03-05T09:30:00Z',
    state: 'confirmed',
    state_history: [{ state: 'confirmed', at: '2026-03-01T09:00:00Z', actor: 'provider' }],
    conversation_id: 'conv1',
    ...overrides,
  };
}

describe('BookingDetailScreen', () => {
  it('renders booking fields and history', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Haircut')).toBeTruthy());
    expect(screen.getByText('Confirmed')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchBookingDetail as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Could not load this booking.')).toBeTruthy());
  });

  it('presents the booking as a dismissable bottom sheet', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());

    await renderBookingDetail();

    // The sheet chrome (scrim close target) is present once loaded.
    await waitFor(() => expect(screen.getByLabelText('Close booking')).toBeTruthy());
  });

  it('tapping the customer button navigates to the customer sheet', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Jamal'));
    });

    await waitFor(() => expect(screen.getByText('customer-sheet:cust1/Jamal')).toBeTruthy());
  });

  it('tapping Cancel booking calls updateBooking with cancelled_manual', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());
    (updateBooking as jest.Mock).mockResolvedValue(baseBooking({ state: 'cancelled_manual' }));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Cancel booking')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Cancel booking'));
    });

    await waitFor(() => expect(updateBooking).toHaveBeenCalledWith(expect.anything(), 'b1', { state: 'cancelled_manual' }));
  });

  it('does not show Cancel booking once a booking is already cancelled', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking({ state: 'cancelled_manual' }));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Haircut')).toBeTruthy());
    expect(screen.queryByText('Cancel booking')).toBeNull();
  });

  it('labels a client-side hold Tentative and offers Confirm while the slot is still live', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(
      baseBooking({ state: 'awaiting_customer_confirmation', starts_at: '2036-03-05T09:00:00Z', ends_at: '2036-03-05T09:30:00Z' }),
    );

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Tentative')).toBeTruthy());
    expect(screen.getByText('Confirm booking')).toBeTruthy();
  });

  it('labels the provider-approval state Awaiting', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(
      baseBooking({ state: 'confirmation_pending_approval', starts_at: '2036-03-05T09:00:00Z', ends_at: '2036-03-05T09:30:00Z' }),
    );

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Awaiting')).toBeTruthy());
  });

  it('degrades a past hold to Cancelled, matching the calendar (never Tentative in the past)', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(
      baseBooking({ state: 'tentative', starts_at: '2020-03-05T09:00:00Z', ends_at: '2020-03-05T09:30:00Z' }),
    );

    await renderBookingDetail();

    // calendarStateOf degrades a past tentative/awaiting to the muted
    // cancelled bucket; the sheet must read the same, not amber "Tentative".
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeTruthy());
    expect(screen.queryByText('Tentative')).toBeNull();
  });

  it('does not offer Confirm for a hold whose slot has already ended', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(
      baseBooking({ state: 'tentative', starts_at: '2020-03-05T09:00:00Z', ends_at: '2020-03-05T09:30:00Z' }),
    );

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Haircut')).toBeTruthy());
    expect(screen.queryByText('Confirm booking')).toBeNull();
  });

  it('shows a completed booking as a final outcome: no Confirm, no Cancel', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking({ state: 'completed' }));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Completed')).toBeTruthy());
    expect(screen.queryByText('Confirm booking')).toBeNull();
    expect(screen.queryByText('Cancel booking')).toBeNull();
  });

  it('labels a cancelled booking with the muted Cancelled pill', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking({ state: 'cancelled_manual' }));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Cancelled')).toBeTruthy());
  });

  it('Reschedule routes to the New booking flow seeded with the slot date', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Reschedule')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Reschedule'));
    });

    await waitFor(() => expect(screen.getByText('new-booking:2026-03-05')).toBeTruthy());
  });

  describe('address row', () => {
    it('shows the CURRENT studio address (joined) with the "Your studio" source label', async () => {
      (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());
      (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: '12 rue des Lilas', addr_city: 'Paris', addr_zip: '75011' });

      await renderBookingDetail();

      await waitFor(() => expect(screen.getByTestId('booking-address-row')).toBeTruthy());
      expect(screen.getByText('12 rue des Lilas, 75011 Paris')).toBeTruthy();
      expect(screen.getByText('Your studio')).toBeTruthy();
    });

    it('is hidden entirely when the provider has no address (street missing)', async () => {
      (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());
      (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: null, addr_city: 'Paris', addr_zip: '75011' });

      await renderBookingDetail();

      await waitFor(() => expect(screen.getByText('Haircut')).toBeTruthy());
      expect(screen.queryByTestId('booking-address-row')).toBeNull();
    });

    it('is hidden entirely when the provider has no address (city missing)', async () => {
      (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());
      (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: '12 rue des Lilas', addr_city: null, addr_zip: '75011' });

      await renderBookingDetail();

      await waitFor(() => expect(screen.getByText('Haircut')).toBeTruthy());
      expect(screen.queryByTestId('booking-address-row')).toBeNull();
    });
  });
});
