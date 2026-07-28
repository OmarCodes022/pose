import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchTenantSettings, updateTenantSettings, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { TenantSettingsScreen } from './TenantSettingsScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/tenant');

let activeQueryClient: QueryClient | undefined;

function baseSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: 'Jamal',
    role: 'Massage therapist',
    app_locale: 'fr',
    languages: ['fr', 'en'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 45,
    approval_timeout_min: 15,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 2,
    quiet_hours: { start: '22:00', end: '08:00' },
    ai_personality: { tone: 'friendly', tutoiement: true, length: 'short', emoji: true },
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

function renderTenantSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="TenantSettings" component={TenantSettingsScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('TenantSettingsScreen', () => {
  it('renders the languages the AI speaks with a Default badge', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Français')).toBeTruthy());
    expect(screen.getByText('English')).toBeTruthy();
    expect(screen.getByText('FR')).toBeTruthy();
    expect(screen.getByText('Default')).toBeTruthy();
  });

  it('tapping a non-default language makes it the default', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ languages: ['fr', 'en'], default_language: 'fr' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('lang-en')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-en'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { default_language: 'en' }),
    );
  });

  it('removing a non-default language persists the shorter list', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ languages: ['fr', 'en'], default_language: 'fr' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('lang-remove-en')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-remove-en'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { languages: ['fr'] }),
    );
  });

  it('removing the default language promotes another to default', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ languages: ['fr', 'en'], default_language: 'fr' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('lang-remove-fr')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-remove-fr'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { languages: ['en'], default_language: 'en' }),
    );
  });

  it('cannot remove the last remaining language', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ languages: ['fr'], default_language: 'fr' }));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('lang-fr')).toBeTruthy());
    expect(screen.queryByTestId('lang-remove-fr')).toBeNull();
  });

  it('adding a language from the sheet persists the extended list', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ languages: ['fr', 'en'], default_language: 'fr' }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('lang-add')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-add'));
    });
    await waitFor(() => expect(screen.getByTestId('lang-option-es')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('lang-option-es'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { languages: ['fr', 'en', 'es'] }),
    );
  });

  it('renders the tone and message-length segmented pickers with a length hint', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Warm')).toBeTruthy());
    expect(screen.getByText('Neutral')).toBeTruthy();
    expect(screen.getByText('Direct')).toBeTruthy();
    expect(screen.getByText('Short')).toBeTruthy();
    expect(screen.getByText('Medium')).toBeTruthy();
    expect(screen.getByText('Detailed')).toBeTruthy();
    expect(screen.getByText('One or two lines. Best for quick booking replies.')).toBeTruthy();
  });

  it('picking a tone saves the flat tenant field `tone`', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('tone-direct')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tone-direct'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { tone: 'direct' }));
    expect(screen.getByTestId('tone-direct').props.accessibilityState?.selected).toBe(true);
  });

  it('picking a message length saves the flat tenant field `msg_len` and updates the hint', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('length-detailed')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('length-detailed'));
    });

    await waitFor(() => expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), { msg_len: 'detailed' }));
    expect(screen.getByText('Fuller answers for prices, prep and policies.')).toBeTruthy();
  });

  it('rolls the tone picker back when the save fails (backend not landed yet)', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }));
    (updateTenantSettings as jest.Mock).mockRejectedValue(new Error('422'));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('tone-direct')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tone-direct'));
    });

    await waitFor(() => expect(screen.getByTestId('tone-warm').props.accessibilityState?.selected).toBe(true));
    expect(screen.getByTestId('tone-direct').props.accessibilityState?.selected).toBe(false);
  });

  it('rolls the length picker back when the save fails and restores the hint', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }));
    (updateTenantSettings as jest.Mock).mockRejectedValue(new Error('422'));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('length-detailed')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('length-detailed'));
    });

    await waitFor(() => expect(screen.getByTestId('length-short').props.accessibilityState?.selected).toBe(true));
    expect(screen.getByText('One or two lines. Best for quick booking replies.')).toBeTruthy();
  });

  it('prefers the flat tone/msg_len fields over ai_personality when present', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(
      baseSettings({ tone: 'neutral', msg_len: 'medium', ai_personality: { tone: 'warm', length: 'short', tutoiement: true, emoji: true } }),
    );

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('tone-neutral').props.accessibilityState?.selected).toBe(true));
    expect(screen.getByTestId('length-medium').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByText('A short paragraph when context helps.')).toBeTruthy();
  });

  it('handles null ai_personality without crashing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_personality: null }));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('AI personality')).toBeTruthy());
    expect(screen.getByTestId('tutoiement-toggle')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchTenantSettings as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Could not load settings.')).toBeTruthy());
  });

  it('toggling tutoiement saves ai_personality with the new value', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('tutoiement-toggle')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('tutoiement-toggle'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ai_personality: expect.objectContaining({ tutoiement: false, emoji: true }) }),
      ),
    );
  });

  it('toggling emoji saves ai_personality with the new value', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('emoji-toggle')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('emoji-toggle'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ai_personality: expect.objectContaining({ emoji: false, tutoiement: true }) }),
      ),
    );
  });
});
