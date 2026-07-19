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

function renderTenantSettings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <TenantSettingsScreen />
    </QueryClientProvider>,
  );
}

describe('TenantSettingsScreen', () => {
  it('pre-fills the form from the fetched settings', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByDisplayValue('fr, en')).toBeTruthy());
    expect(screen.getByDisplayValue('45')).toBeTruthy();
    expect(screen.getByDisplayValue('friendly')).toBeTruthy();
  });

  it('handles null quiet_hours and ai_personality without crashing', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ quiet_hours: null, ai_personality: null }));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Save settings')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    (fetchTenantSettings as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Could not load settings.')).toBeTruthy());
  });

  it('tapping Save calls updateTenantSettings with the edited fields', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    const languagesInput = await screen.findByDisplayValue('fr, en');
    await act(async () => {
      fireEvent.changeText(languagesInput, 'fr, en, es');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save settings'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ languages: ['fr', 'en', 'es'], confirmation_window_min: 45 }),
      ),
    );
  });

  it('switching approval timeout behavior updates on save', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings());

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByText('Auto-approve')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Auto-approve'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save settings'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ approval_timeout_behavior: 'auto_approve' }),
      ),
    );
  });

  it('toggling the AI kill switch saves ai_globally_paused', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_globally_paused: false }));
    (updateTenantSettings as jest.Mock).mockResolvedValue(baseSettings({ ai_globally_paused: true }));

    await renderTenantSettings();

    await waitFor(() => expect(screen.getByTestId('ai-kill-switch')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('ai-kill-switch'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save settings'));
    });

    await waitFor(() =>
      expect(updateTenantSettings).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ ai_globally_paused: true })),
    );
  });

  it('shows an error message when saving fails', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue(baseSettings());
    (updateTenantSettings as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderTenantSettings();

    await screen.findByDisplayValue('fr, en');
    await act(async () => {
      fireEvent.press(screen.getByText('Save settings'));
    });

    await waitFor(() => expect(screen.getByText('Could not save settings. Try again.')).toBeTruthy());
  });
});
