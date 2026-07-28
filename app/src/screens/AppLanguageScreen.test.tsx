import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { AppLanguageScreen } from './AppLanguageScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/tenant');

let activeQueryClient: QueryClient | undefined;

function baseSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
    role: null,
    app_locale: 'en',
    languages: ['fr', 'en'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 45,
    approval_timeout_min: 15,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 2,
    quiet_hours: null,
    ai_personality: null,
    ai_globally_paused: false,
    addr_street: null,
    addr_city: null,
    addr_zip: null,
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

function renderAppLanguage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="AppLanguage" component={AppLanguageScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('AppLanguageScreen', () => {
  it('renders the language options', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderAppLanguage();

    await waitFor(() => expect(screen.getByText('Français')).toBeTruthy());
    expect(screen.getByText('Русский')).toBeTruthy();
    expect(screen.getByText('Spanish')).toBeTruthy();
  });

  it('marks the current locale as selected', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ app_locale: 'fr' }));

    await renderAppLanguage();

    await waitFor(() => expect(screen.getByText('✓')).toBeTruthy());
  });

  it('selecting a different language saves app_locale', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ app_locale: 'en' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ app_locale: 'fr' }));

    await renderAppLanguage();

    await waitFor(() => expect(screen.getByTestId('lang-fr')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-fr'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { app_locale: 'fr' }));
  });
});
