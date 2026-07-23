import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import { fetchTenantExport, requestDataDeletion } from '../api/dataPrivacy';
import { fetchTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { DataPrivacyScreen } from './DataPrivacyScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/dataPrivacy');
jest.mock('../api/tenant');
jest.mock('../auth/AuthContext');

let activeQueryClient: QueryClient | undefined;
const signOut = jest.fn().mockResolvedValue(undefined);

function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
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
    business_address: null,
    access_info: null,
    share_address_on_confirm: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  signOut.mockClear();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
  (useAuth as jest.Mock).mockReturnValue({ signOut });
  (fetchTenantSettings as jest.Mock).mockResolvedValue(tenantSettings());
  jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

const Stack = createNativeStackNavigator();

function renderDataPrivacy() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="DataPrivacy" component={DataPrivacyScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('DataPrivacyScreen', () => {
  it('tapping Export data fetches the export and opens the share sheet', async () => {
    const exportData = { tenant: { business_name: 'Chez Test' } };
    (fetchTenantExport as jest.Mock).mockResolvedValue(exportData);

    await renderDataPrivacy();

    await act(async () => {
      fireEvent.press(screen.getByText('Export my data'));
    });

    await waitFor(() => expect(Share.share).toHaveBeenCalledWith({ message: JSON.stringify(exportData, null, 2) }));
  });

  it('shows an error message when export fails', async () => {
    (fetchTenantExport as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderDataPrivacy();

    await act(async () => {
      fireEvent.press(screen.getByText('Export my data'));
    });

    await waitFor(() => expect(screen.getByText('Could not export your data. Try again.')).toBeTruthy());
  });

  it('Delete everything is disabled until the typed text matches the business name exactly', async () => {
    await renderDataPrivacy();

    await waitFor(() => expect(screen.getByText('Delete everything')).toBeTruthy());
    expect(screen.getByText('Delete everything')).toBeDisabled();

    const input = screen.getByPlaceholderText('Business name');
    await act(async () => {
      fireEvent.changeText(input, 'wrong name');
    });
    expect(screen.getByText('Delete everything')).toBeDisabled();

    await act(async () => {
      fireEvent.changeText(input, 'Chez Test');
    });
    await waitFor(() => expect(screen.getByText('Delete everything')).not.toBeDisabled());
  });

  it('tapping Delete everything with the matching name calls requestDataDeletion then signs out', async () => {
    (requestDataDeletion as jest.Mock).mockResolvedValue(undefined);

    await renderDataPrivacy();

    const input = await screen.findByPlaceholderText('Business name');
    await act(async () => {
      fireEvent.changeText(input, 'Chez Test');
    });
    await waitFor(() => expect(screen.getByText('Delete everything')).not.toBeDisabled());
    await act(async () => {
      fireEvent.press(screen.getByText('Delete everything'));
    });

    await waitFor(() => expect(requestDataDeletion).toHaveBeenCalledWith(expect.anything(), 'Chez Test'));
    expect(signOut).toHaveBeenCalled();
  });

  it('shows an error message when deletion fails and does not sign out', async () => {
    (requestDataDeletion as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderDataPrivacy();

    const input = await screen.findByPlaceholderText('Business name');
    await act(async () => {
      fireEvent.changeText(input, 'Chez Test');
    });
    await waitFor(() => expect(screen.getByText('Delete everything')).not.toBeDisabled());
    await act(async () => {
      fireEvent.press(screen.getByText('Delete everything'));
    });

    await waitFor(() => expect(screen.getByText('Could not delete your data. Try again.')).toBeTruthy());
    expect(signOut).not.toHaveBeenCalled();
  });
});
