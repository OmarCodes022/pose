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

describe('AddressScreen', () => {
  it('renders the address fields and share toggle', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAddress();

    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());
    expect(screen.getByText('Studio address')).toBeTruthy();
    expect(screen.getByText('Access notes')).toBeTruthy();
    expect(screen.getByText('Share only after confirmation')).toBeTruthy();
  });

  it('toggling share saves share_address_on_confirm', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ share_address_on_confirm: false }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAddress();

    await waitFor(() => expect(screen.getByTestId('share-address-toggle')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('share-address-toggle'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { share_address_on_confirm: true }));
  });

  it('defaults to Private mode: shows the share toggle and the private explainer', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'private' }));

    await renderAddress();

    await waitFor(() => expect(screen.getByTestId('address-visibility-private')).toBeTruthy());
    expect(screen.getByTestId('share-address-toggle')).toBeTruthy();
    expect(screen.getByText(/Your address stays hidden until a client confirms/)).toBeTruthy();
    expect(screen.queryByText(/can share your address anytime/)).toBeNull();
  });

  it('Public mode hides the share toggle and shows the public explainer', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'public' }));

    await renderAddress();

    await waitFor(() => expect(screen.getByText(/can share your address anytime/)).toBeTruthy());
    expect(screen.queryByTestId('share-address-toggle')).toBeNull();
    expect(screen.queryByText(/Your address stays hidden until a client confirms/)).toBeNull();
  });

  it('selecting Public saves address_visibility, and the studio address stays editable in both modes', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'private' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ address_visibility: 'public' }));

    await renderAddress();

    // Studio address is editable in Private mode.
    await waitFor(() => expect(screen.getByDisplayValue('12 rue des Lilas')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('address-visibility-public'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { address_visibility: 'public' }));
  });
});
