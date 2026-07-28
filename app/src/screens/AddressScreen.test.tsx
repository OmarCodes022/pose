import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { AddressScreen } from './AddressScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/tenant');

let activeQueryClient: QueryClient | undefined;

function baseSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
    role: null,
    app_locale: 'fr',
    languages: ['fr'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 45,
    approval_timeout_min: 15,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 2,
    quiet_hours: null,
    ai_personality: null,
    ai_globally_paused: false,
    addr_street: '12 rue des Lilas',
    addr_city: 'Paris',
    addr_zip: '75011',
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

const Stack = createNativeStackNavigator();

function renderAddress() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Address" component={AddressScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

function selectedOf(testID: string): boolean | undefined {
  return screen.getByTestId(testID).props.accessibilityState?.selected;
}

describe('AddressScreen', () => {
  it('renders the four address fields and both radio cards with the design copy', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAddress();

    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
    expect(screen.getByDisplayValue('Paris')).toBeTruthy();
    expect(screen.getByDisplayValue('75011')).toBeTruthy();
    expect(screen.getByText('Street')).toBeTruthy();
    expect(screen.getByText('City')).toBeTruthy();
    expect(screen.getByText('Postcode')).toBeTruthy();
    expect(screen.getByText('Access notes')).toBeTruthy();
    expect(screen.getByText('Who can get your address')).toBeTruthy();
    expect(screen.getByText('Private · after confirmation')).toBeTruthy();
    expect(screen.getByText('Public · AI shares on request')).toBeTruthy();
    expect(screen.getByText(/Hidden until a client confirms/)).toBeTruthy();
    expect(screen.getByText(/The AI gives it to anyone who asks/)).toBeTruthy();
  });

  it('marks the Private card selected when address_visibility is private', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'private' }));

    await renderAddress();

    await waitFor(() => expect(selectedOf('addr-mode-private')).toBe(true));
    expect(selectedOf('addr-mode-public')).toBe(false);
  });

  it('tapping Public writes the one flag and flips the selection optimistically', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'private' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'public' }));

    await renderAddress();
    await waitFor(() => expect(selectedOf('addr-mode-private')).toBe(true));

    // After the save, the invalidated tenant query refetches - serve the
    // post-save server state so the re-sync confirms (not clobbers) the flip.
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'public' }));
    await act(async () => {
      fireEvent.press(screen.getByTestId('addr-mode-public'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { address_visibility: 'public' }));
    await waitFor(() => expect(selectedOf('addr-mode-public')).toBe(true));
    expect(selectedOf('addr-mode-private')).toBe(false);
  });

  it('rolls the radio back when the save fails', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'private' }));
    (updateTenantSettings as jest.Mock).mockRejectedValue(new Error('nope'));

    await renderAddress();
    await waitFor(() => expect(selectedOf('addr-mode-private')).toBe(true));

    await act(async () => {
      fireEvent.press(screen.getByTestId('addr-mode-public'));
    });

    await waitFor(() => expect(selectedOf('addr-mode-private')).toBe(true));
    expect(selectedOf('addr-mode-public')).toBe(false);
  });

  it('shows the blocked-AI danger card when the street is missing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_street: null }));

    await renderAddress();

    await waitFor(() => expect(screen.getByText('No address yet')).toBeTruthy());
    expect(screen.getByText(/Your AI needs at least one service and your address/)).toBeTruthy();
  });

  it('shows the blocked-AI danger card when the city is missing (street alone is not enough)', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_city: null }));

    await renderAddress();

    await waitFor(() => expect(screen.getByText('No address yet')).toBeTruthy());
  });

  it('saves the street field on end editing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_street: '5 rue Oberkampf' }));

    await renderAddress();
    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('12 rue des Lilas'), '5 rue Oberkampf');
    });
    await act(async () => {
      fireEvent(screen.getByDisplayValue('5 rue Oberkampf'), 'endEditing');
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { addr_street: '5 rue Oberkampf' }));
  });

  it('saves the city and postcode fields independently on end editing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAddress();
    await waitFor(() => expect(screen.getByDisplayValue('Paris')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('Paris'), 'Lyon');
    });
    await act(async () => {
      fireEvent(screen.getByDisplayValue('Lyon'), 'endEditing');
    });
    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { addr_city: 'Lyon' }));

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('75011'), '69001');
    });
    await act(async () => {
      fireEvent(screen.getByDisplayValue('69001'), 'endEditing');
    });
    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { addr_zip: '69001' }));
  });

  it('rolls the street field back to the saved value when the save fails', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockRejectedValue(new Error('nope'));

    await renderAddress();
    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('12 rue des Lilas'), '5 rue Oberkampf');
    });
    await act(async () => {
      fireEvent(screen.getByDisplayValue('5 rue Oberkampf'), 'endEditing');
    });

    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
    expect(screen.queryByDisplayValue('5 rue Oberkampf')).toBeNull();
  });

  describe('derived preview card', () => {
    // "What the AI sends" is the card's static header - it renders on the
    // very first paint, before the tenant query resolves, so it is never a
    // safe wait target on its own. Every test here waits on something that
    // only becomes true once the fetched data has synced into the fields
    // (a TextInput's displayValue, or the data-gated blocked-AI banner),
    // THEN asserts on the derived card - otherwise the assertion can race
    // the still-pending fetch and see the pre-load empty fields.
    it('shows the joined address line, the zone badge, and no incomplete footer when street and city are set', async () => {
      (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

      await renderAddress();

      await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
      expect(screen.getByText('12 rue des Lilas, 75011 Paris')).toBeTruthy();
      // The settings preview card's zone badge is just the teardrop + the
      // zoneFrom() value (no separate "Zone" caption - that micro-label is
      // onboarding-only, per ADDRESS_CHANGE.md section 4).
      expect(screen.getByText('Paris 11e')).toBeTruthy();
      expect(screen.queryByText('Add a street and city to switch the AI on.')).toBeNull();
    });

    it('shows the access notes line only when access notes are present', async () => {
      (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_access_txt: 'Digicode 24B12' }));

      await renderAddress();

      await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
      expect(screen.getAllByText('Digicode 24B12').length).toBeGreaterThan(0);
    });

    it('hides the zone badge when neither the postcode nor the city yields a zone', async () => {
      (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_zip: null, addr_city: null }));

      await renderAddress();

      await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
      expect(screen.queryByText(/^Paris \d/)).toBeNull();
    });

    it('shows the incomplete-address footer when the city is blank, using the em-dash-free fallback line', async () => {
      (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_city: null, addr_zip: null }));

      await renderAddress();

      // addressLine() falls back to the street alone (still non-empty), not
      // the "—" placeholder, since only the city (and here, the zip) is
      // missing.
      await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
      expect(screen.getByText('12 rue des Lilas')).toBeTruthy();
      expect(screen.getByText('Add a street and city to switch the AI on.')).toBeTruthy();
    });

    it('shows the "—" fallback body when every field is blank', async () => {
      (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ addr_street: null, addr_city: null, addr_zip: null }));

      await renderAddress();

      // Every field is blank, so no TextInput ever carries a non-empty
      // displayValue to wait on - the data-gated blocked-AI banner is the
      // signal that the fetch has actually resolved.
      await waitFor(() => expect(screen.getByText('No address yet')).toBeTruthy());
      expect(screen.getByText('—')).toBeTruthy();
    });
  });
});
