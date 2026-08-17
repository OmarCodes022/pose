import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { Service } from '../api/services';
import type { TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import i18n from '../i18n';
import type { SettingsStackParamList } from '../navigation/types';
import { SettingsScreen } from './SettingsScreen';

jest.mock('../api/useApiClient');
jest.mock('../auth/AuthContext');

// A tenant with an address and one active service = the AI is NOT blocked,
// so the kill-switch renders as a toggle by default.
function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Studio Test',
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
    addr_street: '12 rue des Lilas',
    addr_city: 'Paris',
    addr_zip: '75011',
    addr_access_txt: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    ...overrides,
  };
}

function service(overrides: Partial<Service> = {}): Service {
  return {
    service_id: 's1',
    name: 'Massage suédois',
    labels: { fr: { name: 'Massage suédois', desc: '' } },
    duration_min: 60,
    buffer_min: 15,
    price_min: 70,
    price_max: null,
    ai_notes: null,
    active: true,
    sort_order: 1,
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
  // i18n is a module-level singleton; always leave it back on English so a
  // language switch in one test never leaks into the next.
  void i18n.changeLanguage('en');
});

function mockClient(
  settings: TenantSettings = tenantSettings(),
  patch: jest.Mock = jest.fn().mockResolvedValue(settings),
  services: Service[] = [service()],
) {
  const get = jest.fn((path: string) => {
    if (path === '/tenant') return Promise.resolve(settings);
    if (path === '/wa-session') return Promise.resolve({ phone_number: null, status: 'linked', last_seen_at: null, qr_code: null, pairing_code: null });
    if (path.startsWith('/services')) {
      // Emulate the real endpoint: only include_inactive=true returns
      // inactive rows; the default list is active services only.
      const all = path.includes('include_inactive=true');
      return Promise.resolve({ services: all ? services : services.filter((s) => s.active) });
    }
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
          <Stack.Screen name="Address" component={probe('address')} />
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

  it('shows the danger AI-unavailable row instead of the toggle when there is no active service', async () => {
    mockClient(tenantSettings(), undefined, [service({ active: false })]);
    await renderSettingsHome();

    // The title names the specific gap (services), matching the inbox banner.
    await waitFor(() => expect(screen.getByText('AI off - no services yet')).toBeTruthy());
    expect(screen.getByText(/Your AI needs at least one service and your address/)).toBeTruthy();
    expect(screen.queryByTestId('ai-kill-switch')).toBeNull();
    expect(screen.queryByText('AI receptionist')).toBeNull();
  });

  it('Finish setup routes to Services when services are the gap', async () => {
    mockClient(tenantSettings(), undefined, []);
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('ai-finish-setup')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('ai-finish-setup'));
    });
    await waitFor(() => expect(screen.getByText('probe:services')).toBeTruthy());
  });

  it('Finish setup routes to Address when the address is the gap', async () => {
    mockClient(tenantSettings({ addr_street: null }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('ai-finish-setup')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('ai-finish-setup'));
    });
    await waitFor(() => expect(screen.getByText('probe:address')).toBeTruthy());
  });

  it('keeps the toggle when setup is complete', async () => {
    mockClient();
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('ai-kill-switch')).toBeTruthy());
    expect(screen.queryByText(/AI off/)).toBeNull();
    expect(screen.queryByTestId('ai-finish-setup')).toBeNull();
  });

  it('address row subtitle reflects the private sharing choice', async () => {
    mockClient(tenantSettings({ address_visibility: 'private' }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Sent only after a client confirms')).toBeTruthy());
    expect(screen.queryByText('Shared on request by the AI')).toBeNull();
  });

  it('address row subtitle reflects the public sharing choice', async () => {
    mockClient(tenantSettings({ address_visibility: 'public' }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Shared on request by the AI')).toBeTruthy());
    expect(screen.queryByText('Sent only after a client confirms')).toBeNull();
  });

  it('shows the studio role ALONE as the profile subtitle from real data (no city half)', async () => {
    mockClient(tenantSettings({ role: 'Massage therapist' }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Massage therapist')).toBeTruthy());
    expect(screen.queryByText(/Massage therapist ·/)).toBeNull();
  });

  it('falls back gracefully when role is null', async () => {
    mockClient(tenantSettings({ role: null }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Add your role')).toBeTruthy());
  });

  it('editing the profile persists business_name and role, with no city field to fill', async () => {
    const { patch } = mockClient(tenantSettings({ business_name: 'Studio Test', role: null }));
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByTestId('edit-profile')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('edit-profile'));
    });

    await waitFor(() => expect(screen.getByTestId('profile-role')).toBeTruthy());
    expect(screen.queryByTestId('profile-city')).toBeNull();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('profile-name'), 'Chez Amélie');
      fireEvent.changeText(screen.getByTestId('profile-role'), 'Massage therapist');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('profile-save'));
    });

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/tenant', { business_name: 'Chez Amélie', role: 'Massage therapist' }));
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

  it('renders in French with no English fallback leakage, including the kill-switch override', async () => {
    await i18n.changeLanguage('fr');
    mockClient();
    await renderSettingsHome();

    await waitFor(() => expect(screen.getByText('Réglages')).toBeTruthy());
    // Wait for the AI-blocked gate to resolve (its own tenant + services
    // queries) before asserting on the kill-switch card below it.
    await waitFor(() => expect(screen.getByTestId('ai-kill-switch')).toBeTruthy());
    expect(screen.getByText('Prestations')).toBeTruthy();
    expect(screen.getByText('Disponibilités')).toBeTruthy();
    expect(screen.getByText('IA & langues')).toBeTruthy();
    expect(screen.getByText('Déroulé de conversation')).toBeTruthy();
    expect(screen.getByText('Règles de réservation')).toBeTruthy();
    expect(screen.getByText('Données & confidentialité')).toBeTruthy();
    // Owner override: the design's "AI kill switch" label never appears in
    // any locale; the French translation of the override does.
    expect(screen.getByText('Réceptionniste IA')).toBeTruthy();
    expect(screen.queryByText('AI receptionist')).toBeNull();
    expect(screen.queryByText('AI kill switch')).toBeNull();
    // No stray English row labels from a missing fr key.
    expect(screen.queryByText('Settings')).toBeNull();
    expect(screen.queryByText('Services')).toBeNull();
    expect(screen.queryByText('Availability')).toBeNull();
  });
});
