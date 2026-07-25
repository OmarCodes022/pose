import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { CustomerDetail } from '../api/customer';
import { fetchCustomerDetail, updateCustomer } from '../api/customer';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { CustomerSheetScreen } from './CustomerSheetScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/customer');

const Stack = createNativeStackNavigator<InboxStackParamList>();

let activeQueryClient: QueryClient | undefined;

function baseCustomer(overrides: Partial<CustomerDetail> = {}): CustomerDetail {
  return {
    customer_id: 'cust1',
    display_name: 'Jamal',
    phone_number: '+15551234567',
    tags: ['vip'],
    notes: 'Prefers evenings',
    vip_note: null,
    blocked: false,
    no_show_count: 1,
    expired_count: 0,
    visit_count: 5,
    bookings: [],
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderCustomerSheet(customerId = 'cust1', customerName = 'Jamal') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="CustomerSheet">
          <Stack.Screen name="CustomerSheet" component={CustomerSheetScreen} initialParams={{ customerId, customerName }} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('CustomerSheetScreen', () => {
  it('renders the customer name, phone, tags and notes from the fetched detail', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    expect(screen.getByText('+15551234567')).toBeTruthy();
    expect(screen.getByText('vip')).toBeTruthy();
    // Notes render in an editable field, so assert on its value.
    expect(screen.getByDisplayValue('Prefers evenings')).toBeTruthy();
  });

  it('adding a tag calls updateCustomer with the appended list', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip'] }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip', 'regular'] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-input')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('tag-input'), 'submitEditing', { nativeEvent: { text: 'regular' } });
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { tags: ['vip', 'regular'] }),
    );
  });

  it('removing a tag calls updateCustomer without it', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip', 'regular'] }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['regular'] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-remove-vip')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-remove-vip'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { tags: ['regular'] }),
    );
  });

  it('editing notes saves on blur', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'old' }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'new note' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('notes-input')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('notes-input'), 'endEditing', { nativeEvent: { text: 'new note' } });
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { notes: 'new note' }),
    );
  });

  it('shows an error state when the request fails', async () => {
    (fetchCustomerDetail as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Could not load this customer.')).toBeTruthy());
  });

  it('shows the booking stats mapped to the design buckets', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ no_show_count: 2, expired_count: 1, visit_count: 9 }));

    await renderCustomerSheet();

    // Done = visit_count, No-shows = no_show_count, Cancelled = expired_count, Total = sum.
    await waitFor(() => expect(screen.getByText('9')).toBeTruthy());
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('renders the empty booking history message when there are no bookings', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ bookings: [] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('No bookings yet.')).toBeTruthy());
  });

  it('tapping Block calls updateCustomer with blocked true', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ blocked: false }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ blocked: true }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Block')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('customer-block'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { blocked: true }),
    );
  });

  it('shows the blocked note and Unblock action for a blocked customer, and unblocking clears it', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ blocked: true }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ blocked: false }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Unblock')).toBeTruthy());
    expect(screen.getByText(/While blocked/)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByTestId('customer-block'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { blocked: false }),
    );
  });
});
