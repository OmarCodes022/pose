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
    // Notes are an editable field now, so assert the seeded value, not text.
    expect(screen.getByTestId('notes-input').props.value).toBe('Prefers evenings');
  });

  it('mounts the staggered scrIn entrance wrapper around the header', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());

    await renderCustomerSheet();

    // The header is wrapped in the ScrIn entrance animation; assert the
    // animated wrapper mounts (frame-by-frame motion is not asserted).
    await waitFor(() => expect(screen.getByTestId('customer-header')).toBeTruthy());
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

    await waitFor(() => expect(screen.getByText('No past visits yet')).toBeTruthy());
  });

  it('adds a tag through the editor and persists it via updateCustomer', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip'] }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip', 'evenings'] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tag-input'), 'evenings');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-add'));
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { tags: ['vip', 'evenings'] }),
    );
  });

  it('removes a tag through the ✕ button and persists the shorter list', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip'] }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ tags: [] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-remove-vip')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-remove-vip'));
    });

    await waitFor(() => expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { tags: [] }));
  });

  it('persists edited notes on blur', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'Prefers evenings' }));
    (updateCustomer as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'Allergic to lavender' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('notes-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('notes-input'), 'Allergic to lavender');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('notes-input'), 'blur');
    });

    await waitFor(() =>
      expect(updateCustomer).toHaveBeenCalledWith(expect.anything(), 'cust1', { notes: 'Allergic to lavender' }),
    );
  });

  it('surfaces the vip note in the role slot under the name', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ vip_note: 'Regular · Paris 11e' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Regular · Paris 11e')).toBeTruthy());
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
