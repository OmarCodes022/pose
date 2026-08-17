import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import type { CustomerDetail } from '../api/customer';
import { fetchCustomerDetail } from '../api/customer';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import i18n from '../i18n';
import type { InboxStackParamList } from '../navigation/types';
import { CustomerSheetScreen } from './CustomerSheetScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/tenant');
// Partial mock: the fetch is stubbed per-test, but useUpdateCustomer (and
// the updateCustomer it wraps) stay REAL so the optimistic cache write +
// rollback path is exercised - persistence is asserted on client.patch.
jest.mock('../api/customer', () => {
  const actual = jest.requireActual<typeof import('../api/customer')>('../api/customer');
  return { ...actual, fetchCustomerDetail: jest.fn() };
});

const Stack = createNativeStackNavigator<InboxStackParamList>();

let activeQueryClient: QueryClient | undefined;
let patchMock: jest.Mock;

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
    active_language: null,
    created_at: null,
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  patchMock = jest.fn().mockResolvedValue({});
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: patchMock });
  // Default studio address for the history list's "no snapshot" fallback;
  // individual tests override this when the address itself is under test.
  (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: '12 rue des Lilas', addr_city: 'Paris', addr_zip: '75011' });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
  // i18n is a module-level singleton; always leave it back on English so a
  // language switch in one test never leaks into the next.
  void i18n.changeLanguage('en');
});

function renderCustomerSheet(customerId = 'cust1', customerName = 'Jamal') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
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

  it('shows the WhatsApp profile photo in the header when the API returns one', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({ photo_url: 'https://pps.whatsapp.net/jamal.jpg' }),
    );

    await renderCustomerSheet();

    const photo = await screen.findByTestId('avatar-photo');
    expect(photo.props.source).toEqual({ uri: 'https://pps.whatsapp.net/jamal.jpg' });
    expect(screen.queryByTestId('avatar-placeholder')).toBeNull();
  });

  it('draws the neutral silhouette placeholder when there is no photo', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ photo_url: null }));

    await renderCustomerSheet();

    expect(await screen.findByTestId('avatar-placeholder')).toBeTruthy();
    expect(screen.queryByTestId('avatar-photo')).toBeNull();
  });

  it('displays the server-resolved name (saved contact name) over the raw override', async () => {
    // No manual override; the resolved name comes from the owner's saved
    // contact name / WhatsApp push name.
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({ display_name: null, resolved_name: 'Maman' }),
    );

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Maman')).toBeTruthy());
  });

  it('renames the contact: the tap-to-edit field saves display_name as the override', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ display_name: null, resolved_name: 'Maman' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('customer-name-edit')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('customer-name-edit'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('customer-name-input'), 'Sofia M.');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('customer-name-input'), 'submitEditing');
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { display_name: 'Sofia M.' }));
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

    await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
  });

  it('shows the language + client-since meta line when the API provides them', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({ active_language: 'fr', created_at: '2023-03-10T00:00:00Z' }),
    );

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('customer-meta')).toBeTruthy());
    expect(screen.getByTestId('customer-meta').props.children).toMatch(/^FR · client since /);
  });

  it('hides the meta line when the API has neither language nor created date', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer());

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    expect(screen.queryByTestId('customer-meta')).toBeNull();
  });

  it('derives the four stat tiles from the booking rows so they agree with the history list', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({
        // Server counters deliberately disagree - the rows win.
        no_show_count: 9,
        expired_count: 9,
        visit_count: 9,
        bookings: [
          { booking_id: 'b1', service_name: 'Suédois', starts_at: '2026-01-05T10:00:00Z', ends_at: '2026-01-05T11:00:00Z', state: 'completed', addr: null },
          { booking_id: 'b2', service_name: 'Suédois', starts_at: '2026-02-05T10:00:00Z', ends_at: '2026-02-05T11:00:00Z', state: 'completed', addr: null },
          { booking_id: 'b3', service_name: 'Suédois', starts_at: '2026-03-05T10:00:00Z', ends_at: '2026-03-05T11:00:00Z', state: 'no_show', addr: null },
          { booking_id: 'b4', service_name: 'Suédois', starts_at: '2026-04-05T10:00:00Z', ends_at: '2026-04-05T11:00:00Z', state: 'cancelled', addr: null },
          { booking_id: 'b5', service_name: 'Suédois', starts_at: '2036-05-05T10:00:00Z', ends_at: '2036-05-05T11:00:00Z', state: 'confirmed', addr: null },
        ],
      }),
    );

    await renderCustomerSheet();

    // total 4 (done 2 + no-show 1 + cancelled 1; the upcoming row is not
    // an outcome), matching the visible history rows.
    await waitFor(() => expect(screen.getByText('4')).toBeTruthy());
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getAllByText('1')).toHaveLength(2);
    expect(screen.getByText('Upcoming')).toBeTruthy();
    expect(screen.getAllByText('Completed')).toHaveLength(2);
    expect(screen.getByText('No-show')).toBeTruthy();
    // 'Cancelled' is both the stat-tile label and the history pill.
    expect(screen.getAllByText('Cancelled')).toHaveLength(2);
  });

  it('renders the empty booking history message when there are no bookings', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ bookings: [] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('No past visits yet')).toBeTruthy());
  });

  it('passes the CURRENT studio address down to the history list for a booking with no snapshot', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue({ addr_street: '5 rue Oberkampf', addr_city: 'Paris', addr_zip: '75011' });
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({
        bookings: [
          { booking_id: 'b1', service_name: 'Haircut', starts_at: '2026-01-05T10:00:00Z', ends_at: '2026-01-05T10:30:00Z', state: 'completed', addr: null },
        ],
      }),
    );

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('5 rue Oberkampf, 75011 Paris')).toBeTruthy());
  });

  it('adds a tag through the editor: the chip appears optimistically and the PATCH persists it', async () => {
    // First fetch: original tags; the post-mutation re-sync returns the
    // saved list so the chip stays after the cache settles.
    (fetchCustomerDetail as jest.Mock)
      .mockResolvedValueOnce(baseCustomer({ tags: ['vip'] }))
      .mockResolvedValue(baseCustomer({ tags: ['vip', 'evenings'] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tag-input'), 'evenings');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-add'));
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { tags: ['vip', 'evenings'] }));
    expect(screen.getByText('evenings')).toBeTruthy();
    expect(screen.getByTestId('tag-input').props.value).toBe('');
  });

  it('commits a tag on submit (Enter) as well as on the + press', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: [] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tag-input'), 'mornings');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('tag-input'), 'submitEditing');
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { tags: ['mornings'] }));
  });

  it('removes a tag through the ✕ button and persists the shorter list', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip'] }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-remove-vip')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-remove-vip'));
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { tags: [] }));
  });

  it('rolls the tag list back when the backend rejects the PATCH', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ tags: ['vip'] }));
    patchMock.mockRejectedValue(new Error('422'));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('tag-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('tag-input'), 'evenings');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('tag-add'));
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalled());
    // Optimistic chip reverted; the original tag survives.
    await waitFor(() => expect(screen.queryByText('evenings')).toBeNull());
    expect(screen.getByText('vip')).toBeTruthy();
  });

  it('persists edited notes on blur', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'Prefers evenings' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('notes-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('notes-input'), 'Allergic to lavender');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('notes-input'), 'blur');
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { notes: 'Allergic to lavender' }));
  });

  it('snaps the notes draft back when the backend rejects the edit', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ notes: 'Prefers evenings' }));
    patchMock.mockRejectedValue(new Error('422'));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByTestId('notes-input')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('notes-input'), 'Allergic to lavender');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('notes-input'), 'blur');
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('notes-input').props.value).toBe('Prefers evenings'));
  });

  it('surfaces the vip note in the role slot under the name', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ vip_note: 'Regular · Paris 11e' }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Regular · Paris 11e')).toBeTruthy());
  });

  it('Call hands off to the OS dialer with a sanitized tel: URL', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ phone_number: '+1 555 123-4567' }));
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Call')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Call'));
    });

    expect(openURL).toHaveBeenCalledWith('tel:+15551234567');
    openURL.mockRestore();
  });

  it('tapping Block patches blocked true optimistically', async () => {
    (fetchCustomerDetail as jest.Mock)
      .mockResolvedValueOnce(baseCustomer({ blocked: false }))
      .mockResolvedValue(baseCustomer({ blocked: true }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Block')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('customer-block'));
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { blocked: true }));
    // The flip lands without a manual refresh (optimistic write, then the
    // cache re-sync): banner + Unblock label appear.
    await waitFor(() => expect(screen.getByText('Unblock')).toBeTruthy());
    expect(screen.getByText(/While blocked/)).toBeTruthy();
  });

  it('shows the blocked note and Unblock action for a blocked customer, and unblocking clears it', async () => {
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(baseCustomer({ blocked: true }));

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Unblock')).toBeTruthy());
    expect(screen.getByText(/While blocked/)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByTestId('customer-block'));
    });

    await waitFor(() => expect(patchMock).toHaveBeenCalledWith('/customers/cust1', { blocked: false }));
  });

  it('renders in French with no English fallback leakage', async () => {
    await i18n.changeLanguage('fr');
    (fetchCustomerDetail as jest.Mock).mockResolvedValue(
      baseCustomer({ bookings: [], active_language: 'fr', created_at: '2023-03-10T00:00:00Z' }),
    );

    await renderCustomerSheet();

    await waitFor(() => expect(screen.getByText('Contact')).toBeTruthy());
    expect(screen.getByText('Appeler')).toBeTruthy();
    expect(screen.getByText('Ouvrir le chat')).toBeTruthy();
    expect(screen.getByText('Bloquer')).toBeTruthy();
    expect(screen.getByText('Étiquettes')).toBeTruthy();
    expect(screen.getByText('Notes privées')).toBeTruthy();
    expect(screen.getByText('Historique')).toBeTruthy();
    expect(screen.getByText('Faits')).toBeTruthy();
    expect(screen.getByText('Absences')).toBeTruthy();
    expect(screen.getByText('Annulés')).toBeTruthy();
    expect(screen.getByText('Aucune visite pour l’instant')).toBeTruthy();
    expect(screen.getByTestId('customer-meta').props.children).toMatch(/^FR · client depuis /);
    // No stray English strings from a missing fr key.
    expect(screen.queryByText('Call')).toBeNull();
    expect(screen.queryByText('Open chat')).toBeNull();
    expect(screen.queryByText('Block')).toBeNull();
    expect(screen.queryByText('Tags')).toBeNull();
    expect(screen.queryByText('Private notes')).toBeNull();
    expect(screen.queryByText('History')).toBeNull();
    expect(screen.queryByText('No past visits yet')).toBeNull();
  });
});
