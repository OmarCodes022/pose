import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchServices, type Service } from '../api/services';
import { useApiClient } from '../api/useApiClient';
import type { SettingsStackParamList } from '../navigation/types';
import { ServicesScreen } from './ServicesScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/services');

const Stack = createNativeStackNavigator<SettingsStackParamList>();

let activeQueryClient: QueryClient | undefined;

function ServiceEditRouteProbe({ route }: NativeStackScreenProps<SettingsStackParamList, 'ServiceEdit'>) {
  return <Text>service-edit:{route.params?.serviceId ?? 'new'}</Text>;
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderServices() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="Services">
          <Stack.Screen name="Services" component={ServicesScreen} />
          <Stack.Screen name="ServiceEdit" component={ServiceEditRouteProbe} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

function fullService(overrides: Partial<Service> = {}): Service {
  return {
    service_id: 's1',
    name: 'Massage',
    labels: { fr: { name: 'Massage', desc: '' } },
    duration_min: 60,
    buffer_min: 0,
    price_min: 40,
    price_max: 60,
    ai_notes: null,
    active: true,
    sort_order: 1,
    ...overrides,
  };
}

describe('ServicesScreen', () => {
  it('renders services with price and duration', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([fullService()]);

    await renderServices();

    await waitFor(() => expect(screen.getByText('Massage')).toBeTruthy());
    expect(screen.getByText(/60 min/)).toBeTruthy();
  });

  it('marks inactive services', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([fullService({ active: false })]);

    await renderServices();

    await waitFor(() => expect(screen.getByText('Inactive')).toBeTruthy());
  });

  it('shows the blocked-AI danger card when there are no services', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);

    await renderServices();

    await waitFor(() => expect(screen.getByText('No services yet')).toBeTruthy());
    expect(screen.getByText(/Your AI needs at least one service and your address/)).toBeTruthy();
    // The add affordance stays reachable so the gap can be fixed in place.
    expect(screen.getByText('Add service')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchServices as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderServices();

    await waitFor(() => expect(screen.getByText('Could not load services.')).toBeTruthy());
  });

  it('tapping a service navigates to edit it', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([fullService()]);

    await renderServices();

    await waitFor(() => expect(screen.getByTestId('service-s1')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('service-s1'));
    });

    await waitFor(() => expect(screen.getByText('service-edit:s1')).toBeTruthy());
  });

  it('tapping Add service navigates to create a new one', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([]);

    await renderServices();

    await waitFor(() => expect(screen.getByText('Add service')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Add service'));
    });

    await waitFor(() => expect(screen.getByText('service-edit:new')).toBeTruthy());
  });
});
