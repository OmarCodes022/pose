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
    city: null,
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
    business_address: '12 rue des Lilas',
    access_info: null,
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
  it('renders the address fields and both radio cards with the design copy', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAddress();

    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
    expect(screen.getByText('Studio address')).toBeTruthy();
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

  it('shows the blocked-AI danger card when no address is set', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ business_address: null }));

    await renderAddress();

    await waitFor(() => expect(screen.getByText('No address yet')).toBeTruthy());
    expect(screen.getByText(/Your AI needs at least one service and your address/)).toBeTruthy();
  });

  it('saves the studio address on end editing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ business_address: '5 rue Oberkampf' }));

    await renderAddress();
    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('12 rue des Lilas'), '5 rue Oberkampf');
    });
    await act(async () => {
      fireEvent(screen.getByDisplayValue('5 rue Oberkampf'), 'endEditing');
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { business_address: '5 rue Oberkampf' }));
  });
});
