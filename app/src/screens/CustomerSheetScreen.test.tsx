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
  it('renders the customer fields pre-filled from the fetched detail', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByDisplayValue('Jamal')).toBeTruthy());
    expect(screen.getByText('+15551234567')).toBeTruthy();
    expect(screen.getByDisplayValue('vip')).toBeTruthy();
    expect(screen.getByDisplayValue('Prefers evenings')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchCustomerDetail as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Could not load this customer.')).toBeTruthy());
  });

  it('shows the booking stats', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ no_show_count: 2, expired_count: 1, visit_count: 9 }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('9')).toBeTruthy());
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
  });

  it('renders the empty booking history message when there are no bookings', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ bookings: [] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('No bookings yet.')).toBeTruthy());
  });

  it('editing fields and tapping Save changes calls updateCustomer with the edited values', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ display_name: 'Jamal B.' }));

    await renderCustomerSheet();

    const nameInput = await screen.findByDisplayValue('Jamal');
    await act(async () => {
      fireEvent.changeText(nameInput, 'Jamal B.');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save changes'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(
        expect.anything(),
        'cust1',
        expect.objectContaining({ display_name: 'Jamal B.', tags: ['vip'], notes: 'Prefers evenings', blocked: false }),
      ),
    );
  });

  it('splits the tags field on commas and trims whitespace before saving', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer());

    await renderCustomerSheet();

    const tagsInput = await screen.findByDisplayValue('vip');
    await act(async () => {
      fireEvent.changeText(tagsInput, 'vip, regular ,  loyal');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save changes'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(
        expect.anything(),
        'cust1',
        expect.objectContaining({ tags: ['vip', 'regular', 'loyal'] }),
      ),
    );
  });

  it('shows an error message when saving fails', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());
    (updateCustomer as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderCustomerSheet();

    await screen.findByDisplayValue('Jamal');
    await act(async () => {
      fireEvent.press(screen.getByText('Save changes'));
    });

    await waitFor(() => expect(screen.getByText('Could not save changes. Try again.')).toBeTruthy());
  });
});
