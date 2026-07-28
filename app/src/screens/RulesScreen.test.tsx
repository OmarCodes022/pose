import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { RulesScreen } from './RulesScreen';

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
    quiet_hours: { start: '22:00', end: '08:00' },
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

function renderRules() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Rules" component={RulesScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('RulesScreen', () => {
  it('renders the booking-rule rows with current values', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderRules();

    await waitFor(() => expect(screen.getByDisplayValue('45')).toBeTruthy());
    expect(screen.getByText('Confirmation window')).toBeTruthy();
    expect(screen.getByText('Approval timeout')).toBeTruthy();
    expect(screen.getByText('Hold')).toBeTruthy();
    expect(screen.getByText('Auto-approve')).toBeTruthy();
  });

  it('switching the timeout behaviour to auto-approve saves it', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ approval_timeout_behavior: 'hold' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderRules();

    await waitFor(() => expect(screen.getByTestId('timeout-behavior-auto_approve')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('timeout-behavior-auto_approve'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { approval_timeout_behavior: 'auto_approve' }));
  });
});
