import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createService, fetchServices, updateService, type Service } from '../api/services';
import { fetchTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import type { SettingsStackParamList } from '../navigation/types';
import { ServiceEditScreen } from './ServiceEditScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/services');
jest.mock('../api/tenant');

const Stack = createNativeStackNavigator<SettingsStackParamList>();

let activeQueryClient: QueryClient | undefined;

function existingService(overrides: Partial<Service> = {}): Service {
  return {
    service_id: 's1',
    name: 'Massage',
    labels: { fr: { name: 'Massage', desc: '60 minutes' } },
    duration_min: 60,
    buffer_min: 15,
    price_min: 40,
    price_max: 75,
    ai_notes: 'Ask about allergies',
    active: true,
    sort_order: 1,
    ...overrides,
  };
}

function tenant(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Salon',
    owner_name: null,
    role: null,
    app_locale: 'fr',
    languages: ['fr', 'en'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 60,
    approval_timeout_min: 30,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 1,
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
  (fetchTenantSettings as jest.Mock).mockResolvedValue(tenant());
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderServiceEdit(serviceId?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="ServiceEdit">
          <Stack.Screen name="ServiceEdit" component={ServiceEditScreen} initialParams={serviceId ? { serviceId } : undefined} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('ServiceEditScreen - editing an existing service', () => {
  it('pre-fills the form from the existing service', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([existingService()]);

    await renderServiceEdit('s1');

    await waitFor(() => expect(screen.getByDisplayValue('Massage')).toBeTruthy());
    expect(screen.getByDisplayValue('60')).toBeTruthy();
    // The language badge shows the current (default) language.
    expect(screen.getByTestId('lang-badge')).toBeTruthy();
    expect(screen.getByText('fr')).toBeTruthy();
  });

  it('shows an error when the service cannot be found', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);

    await renderServiceEdit('unknown');

    await waitFor(() => expect(screen.getByText('Could not find this service.')).toBeTruthy());
  });

  it('the language badge switches which language is edited', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([
      existingService({ labels: { fr: { name: 'Massage', desc: 'FR desc' }, en: { name: 'Massage EN', desc: 'EN desc' } } }),
    ]);

    await renderServiceEdit('s1');

    await waitFor(() => expect(screen.getByDisplayValue('Massage')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-badge'));
    });

    await waitFor(() => expect(screen.getByDisplayValue('Massage EN')).toBeTruthy());
    expect(screen.getByText('en')).toBeTruthy();
  });

  it('tapping Save calls updateService with the edited fields', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([existingService()]);
    (updateService as jest.Mock).mockResolvedValue(existingService());

    await renderServiceEdit('s1');

    const nameInput = await screen.findByDisplayValue('Massage');
    await act(async () => {
      fireEvent.changeText(nameInput, 'Massage suedois');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('save-service'));
    });

    await waitFor(() =>
      expect(updateService).toHaveBeenCalledWith(
        expect.anything(),
        's1',
        expect.objectContaining({
          labels: { fr: { name: 'Massage suedois', desc: '60 minutes' } },
          duration_min: 60,
          active: true,
        }),
      ),
    );
    // price_max is not surfaced, so it must not be sent (preserving any range).
    const call = (updateService as jest.Mock).mock.calls[0][2];
    expect(call).not.toHaveProperty('price_max');
  });

  it('shows an error message when saving fails', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([existingService()]);
    (updateService as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderServiceEdit('s1');

    await screen.findByDisplayValue('Massage');
    await act(async () => {
      fireEvent.press(screen.getByTestId('save-service'));
    });

    await waitFor(() => expect(screen.getByText('Could not save this service. Try again.')).toBeTruthy());
  });
});

describe('ServiceEditScreen - creating a new service', () => {
  it('starts with a blank form and Save disabled until required fields are filled', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);

    await renderServiceEdit(undefined);

    await waitFor(() => expect(screen.getByTestId('save-service')).toBeTruthy());
    expect(screen.getByTestId('save-service')).toBeDisabled();
  });

  it('filling in required fields and tapping Save calls createService', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);
    (createService as jest.Mock).mockResolvedValue(existingService());

    await renderServiceEdit(undefined);

    await waitFor(() => expect(screen.getByPlaceholderText('Name')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Name'), 'Haircut');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Description'), '30 min cut');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('60'), '30');
    });

    await waitFor(() => expect(screen.getByTestId('save-service')).not.toBeDisabled());
    await act(async () => {
      fireEvent.press(screen.getByTestId('save-service'));
    });

    await waitFor(() =>
      expect(createService).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ labels: { fr: { name: 'Haircut', desc: '30 min cut' } }, duration_min: 30 }),
      ),
    );
  });
});
