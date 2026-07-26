import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import type { SettingsStackParamList } from '../navigation/types';
import { SettingsScreen } from './SettingsScreen';

jest.mock('../api/useApiClient');
jest.mock('../auth/AuthContext');

function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Studio Test',
    owner_name: null,
    role: null,
    city: null,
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
    business_address: null,
    access_info: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    ...overrides,
  };
}

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useAuth as jest.Mock).mockReturnValue({ signOut: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function mockClient(settings: TenantSettings = tenantSettings(), patch: jest.Mock = jest.fn().mockResolvedValue(settings)) {
  const get = jest.fn((path: string) => {
    if (path === '/tenant') return Promise.resolve(settings);
    if (path === '/wa-session') return Promise.resolve({ phone_number: null, status: 'linked', last_seen_at: null, qr_code: null, pairing_code: null });
    return Promise.resolve({});
  });
  (useApiClient as jest.Mock).mockReturnValue({ get, post: jest.fn(), patch, delete: jest.fn() });
  return { get, patch };
}

const Stack = createNativeStackNavigator<SettingsStackParamList>();

function probe(name: string) {
  return function Probe() {
    return <Text>probe:{name}</Text>;
  };
}

function renderSettingsHome() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="SettingsHome">
          <Stack.Screen name="SettingsHome" component={SettingsScreen} />
          <Stack.Screen name="Services" component={probe('services')} />
          <Stack.Screen name="Hours" component={probe('hours')} />
          <Stack.Screen name="TenantSettings" component={probe('tenant')} />
          <Stack.Screen name="FlowEditor" component={probe('flow')} />
          <Stack.Screen name="DataPrivacy" component={probe('privacy')} />
          <Stack.Screen name="WhatsAppStatus" component={probe('whatsapp')} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('SettingsScreen', () => {
  it('renders rows for each settings area', async () => {
    mockClient();
    await renderSettingsHome();

    expect(screen.getByText('Settings')).toBeTruthy();
    expect(screen.getByText('Services')).toBeTruthy();
    expect(screen.getByText('Availability')).toBeTruthy();
    expect(screen.getByText('AI & languages')).toBeTruthy();
    expect(screen.getByText('Conversation flow')).toBeTruthy();
    expect(screen.getByText('Booking rules')).toBeTruthy();
    expect(screen.getByText('Data & privacy')).toBeTruthy();
    expect(screen.getByText('WhatsApp')).toBeTruthy();
    expect(screen.getByText('SMS')).toBeTruthy();
  });

  it('navigates to Services', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('Services'));
    });
    await waitFor(() => expect(screen.getByText('probe:services')).toBeTruthy());
  });

  it('navigates to Availability (Hours)', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('Availability'));
    });
    await waitFor(() => expect(screen.getByText('probe:hours')).toBeTruthy());
  });

  it('navigates to AI & languages (TenantSettings)', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('AI & languages'));
    });
    await waitFor(() => expect(screen.getByText('probe:tenant')).toBeTruthy());
  });

  it('navigates to Conversation flow', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('Conversation flow'));
    });
    await waitFor(() => expect(screen.getByText('probe:flow')).toBeTruthy());
  });

  it('navigates to Data & privacy', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('Data & privacy'));
    });
    await waitFor(() => expect(screen.getByText('probe:privacy')).toBeTruthy());
  });

  it('navigates to WhatsApp', async () => {
    mockClient();
    await renderSettingsHome();
    await act(async () => {
      fireEvent.press(screen.getByText('WhatsApp'));
    });
    await waitFor(() => expect(screen.getByText('probe:whatsapp')).toBeTruthy());
  });

  it('shows the linked WhatsApp status from the wa-session query', async () => {
    mockClient();
    await renderSettingsHome();
    await waitFor(() => expect(screen.getByText('Linked')).toBeTruthy());
  });

  it('shows an honest not-connected status for the SMS row', async () => {
    mockClient();
    await renderSettingsHome();
    await waitFor(() => expect(screen.getByText('Not connected')).toBeTruthy());
  });

  it('toggling the AI kill switch saves ai_globally_paused', async () => {
    const { patch } = mockClient(tenantSettings({ ai_globally_paused: false }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('ai-kill-switch')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('ai-kill-switch'));
    });

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/tenant', { ai_globally_paused: true }));
  });

  it('shows the studio role and city as the profile subtitle from real data', async () => {
    mockClient(tenantSettings({ role: 'Massage therapist', city: 'Lyon' }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Massage therapist · Lyon')).toBeTruthy());
  });

  it('falls back gracefully when role and city are null', async () => {
    mockClient(tenantSettings({ role: null, city: null }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Add your role and city')).toBeTruthy());
  });

  it('editing the profile persists business_name, role and city', async () => {
    const { patch } = mockClient(tenantSettings({ business_name: 'Studio Test', role: null, city: null }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('edit-profile')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile'));
    });

    await waitFor(() => expect(screen.getByTestId('profile-role')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('profile-name'), 'Chez Amélie');
      fireEvent.changeText(screen.getByTestId('profile-role'), 'Massage therapist');
      fireEvent.changeText(screen.getByTestId('profile-city'), 'Paris');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('profile-save'));
    });

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/tenant', { business_name: 'Chez Amélie', role: 'Massage therapist', city: 'Paris' }),
    );
  });

  it('tapping Sign out calls signOut', async () => {
    const signOut = jest.fn();
    (useAuth as jest.Mock).mockReturnValue({ signOut });
    mockClient();
    await renderSettingsHome();

    await act(async () => {
      fireEvent.press(screen.getByText('Sign out'));
    });
    expect(signOut).toHaveBeenCalled();
  });
});
