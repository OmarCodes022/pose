import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createBooking } from '../api/bookings';
import { searchCustomers } from '../api/customer';
import { fetchServices } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList } from '../navigation/types';
import { NewBookingScreen } from './NewBookingScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/bookings');
jest.mock('../api/customer');
jest.mock('../api/services');

const Stack = createNativeStackNavigator<CalendarStackParamList>();

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn() });
  (fetchServices as jest.Mock).mockResolvedValue([{ service_id: 's1', name: 'Haircut', duration_min: 30, buffer_min: 0 }]);
  (searchCustomers as jest.Mock).mockResolvedValue([]);
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderNewBooking() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="NewBooking">
          <Stack.Screen name="NewBooking" component={NewBookingScreen} initialParams={{ initialDate: '2026-03-05' }} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('NewBookingScreen', () => {
  it('searching for a customer shows results, and selecting one shows it as chosen', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([
      { customer_id: 'cust1', display_name: 'Jamal Benali', phone_number: '+15551234567' },
    ]);

    await renderNewBooking();

    const searchInput = screen.getByPlaceholderText('Search by name or phone');
    await act(async () => {
      fireEvent.changeText(searchInput, 'jamal');
    });
    await act(async () => {
      fireEvent(searchInput, 'submitEditing');
    });

    await waitFor(() => expect(screen.getByText('Jamal Benali')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Jamal Benali'));
    });

    await waitFor(() => expect(screen.queryByPlaceholderText('Search by name or phone')).toBeNull());
    expect(screen.getByText('Jamal Benali')).toBeTruthy();
    expect(screen.getByText('Change')).toBeTruthy();
  });

  it('pre-selects the first service and opens a picker to change it', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([
      { service_id: 's1', name: 'Haircut', duration_min: 30, buffer_min: 0 },
      { service_id: 's2', name: 'Colour', duration_min: 60, buffer_min: 0 },
    ]);

    await renderNewBooking();

    // The first service is shown pre-filled in the field (design default).
    await waitFor(() => expect(screen.getByText('Haircut · 30 min')).toBeTruthy());

    // Tapping the field opens the picker listing every service.
    await act(async () => {
      fireEvent.press(screen.getByText('Haircut · 30 min'));
    });
    await waitFor(() => expect(screen.getByText('Colour · 60 min')).toBeTruthy());

    // Picking another service updates the field and collapses the picker.
    await act(async () => {
      fireEvent.press(screen.getByText('Colour · 60 min'));
    });
    await waitFor(() => expect(screen.getByText('Colour · 60 min')).toBeTruthy());
  });

  it('Create booking is disabled until a customer is selected (service is pre-filled)', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([
      { customer_id: 'cust1', display_name: 'Jamal Benali', phone_number: '+15551234567' },
    ]);

    await renderNewBooking();

    await waitFor(() => expect(screen.getByText('Haircut · 30 min')).toBeTruthy());
    // Service is already selected, so only the missing customer keeps it disabled.
    expect(screen.getByText('Create booking')).toBeDisabled();

    const searchInput = screen.getByPlaceholderText('Search by name or phone');
    await act(async () => {
      fireEvent.changeText(searchInput, 'jamal');
    });
    await act(async () => {
      fireEvent(searchInput, 'submitEditing');
    });
    await waitFor(() => expect(screen.getByText('Jamal Benali')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Jamal Benali'));
    });

    await waitFor(() => expect(screen.getByText('Create booking')).not.toBeDisabled());
  });

  it('tapping Create booking calls createBooking with the selected customer, service, and typed time', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([
      { customer_id: 'cust1', display_name: 'Jamal Benali', phone_number: '+15551234567' },
    ]);
    (createBooking as jest.Mock).mockResolvedValue({});

    await renderNewBooking();

    await waitFor(() => expect(screen.getByText('Haircut · 30 min')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Haircut · 30 min'));
    });

    const searchInput = screen.getByPlaceholderText('Search by name or phone');
    await act(async () => {
      fireEvent.changeText(searchInput, 'jamal');
    });
    await act(async () => {
      fireEvent(searchInput, 'submitEditing');
    });
    await waitFor(() => expect(screen.getByText('Jamal Benali')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Jamal Benali'));
    });

    await waitFor(() => expect(screen.getByText('Create booking')).not.toBeDisabled());
    await act(async () => {
      fireEvent.press(screen.getByText('Create booking'));
    });

    await waitFor(() =>
      expect(createBooking).toHaveBeenCalledWith(expect.anything(), {
        customer_id: 'cust1',
        service_id: 's1',
        starts_at: '2026-03-05T09:00:00+00:00',
      }),
    );
  });

  it('shows an error message when creating the booking fails', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([
      { customer_id: 'cust1', display_name: 'Jamal Benali', phone_number: '+15551234567' },
    ]);
    (createBooking as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderNewBooking();

    await waitFor(() => expect(screen.getByText('Haircut · 30 min')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Haircut · 30 min'));
    });
    const searchInput = screen.getByPlaceholderText('Search by name or phone');
    await act(async () => {
      fireEvent.changeText(searchInput, 'jamal');
    });
    await act(async () => {
      fireEvent(searchInput, 'submitEditing');
    });
    await waitFor(() => expect(screen.getByText('Jamal Benali')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Jamal Benali'));
    });
    await waitFor(() => expect(screen.getByText('Create booking')).not.toBeDisabled());
    await act(async () => {
      fireEvent.press(screen.getByText('Create booking'));
    });

    await waitFor(() => expect(screen.getByText('Could not create this booking. Try again.')).toBeTruthy());
  });
});
