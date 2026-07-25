import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator, type BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchBookingDetail, updateBooking, type BookingDetail } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';
import { BookingDetailScreen } from './BookingDetailScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/bookings');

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

function CalendarStackNavigator() {
  return (
    <CalendarStack.Navigator initialRouteName="BookingDetail">
      <CalendarStack.Screen name="BookingDetail" component={BookingDetailScreen} initialParams={{ bookingId: 'b1' }} />
      <CalendarStack.Screen name="CustomerSheet" component={CustomerSheetRouteProbe} />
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

  it('rescheduling submits the typed new starts_at', async () => {
    (fetchBookingDetail as jest.Mock).mockResolvedValue(baseBooking());
    (updateBooking as jest.Mock).mockResolvedValue(baseBooking({ starts_at: '2026-03-06T10:00:00Z' }));

    await renderBookingDetail();

    await waitFor(() => expect(screen.getByText('Reschedule')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Reschedule'));
    });

    const input = screen.getByPlaceholderText('2026-03-06T10:00:00+00:00');
    await act(async () => {
      fireEvent.changeText(input, '2026-03-06T10:00:00+00:00');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save new time'));
    });

    await waitFor(() =>
      expect(updateBooking).toHaveBeenCalledWith(expect.anything(), 'b1', { starts_at: '2026-03-06T10:00:00+00:00' }),
    );
  });
});
