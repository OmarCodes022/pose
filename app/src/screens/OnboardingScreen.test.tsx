import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createTenant } from '../api/onboarding';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { OnboardingScreen } from './OnboardingScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/onboarding');
jest.mock('../api/waSession');

const mockSignOut = jest.fn();
jest.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ signOut: mockSignOut }),
}));

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
  // Step 2 (Connect WhatsApp) launches + polls the session; keep it inert.
  (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });
  (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
    phone_number: null,
    status: 'connecting',
    last_seen_at: null,
    qr_code: null,
    pairing_code: null,
    pairing_code_created_at: null,
  });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

async function renderOnboarding() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
      <QueryClientProvider client={queryClient}>
        <OnboardingScreen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return { invalidateSpy };
}

describe('OnboardingScreen', () => {
  it('persists the studio on Continue, advances to Connect WhatsApp, and only enters the app on "Enter posé"', async () => {
    (createTenant as jest.Mock).mockResolvedValue({ business_name: 'Chez Jamal' });
    const { invalidateSpy } = await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
      // 'fr' is selected by default (and is therefore the default language);
      // tapping 'English' adds it to the spoken languages.
      fireEvent.press(screen.getByText('English'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() =>
      expect(createTenant).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          business_name: 'Chez Jamal',
          languages: ['fr', 'en'],
          default_language: 'fr',
          timezone: expect.any(String),
        }),
      ),
    );
    // Step 2 is shown, and the tenant query is NOT flipped yet.
    await waitFor(() => expect(screen.getByText('Connect WhatsApp')).toBeTruthy());
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: ['tenant'] });

    // "Enter posé" completes onboarding.
    await act(async () => {
      fireEvent.press(screen.getByText('Enter posé'));
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tenant'] });
  });

  it('launches the WhatsApp link flow when the connect step appears', async () => {
    (createTenant as jest.Mock).mockResolvedValue({ business_name: 'Chez Jamal' });
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Connect WhatsApp')).toBeTruthy());
    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalled());
  });

  it('rejects a blank business name without calling createTenant', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Business name is required.')).toBeTruthy());
    expect(createTenant).not.toHaveBeenCalled();
  });

  it('keeps at least one language selected (the default) even after deselecting', async () => {
    (createTenant as jest.Mock).mockResolvedValue({ business_name: 'Chez Jamal' });
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
      // Try to remove the only selected language ('Français'); the picker
      // must keep it so a default language always remains.
      fireEvent.press(screen.getByText('Français'));
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() =>
      expect(createTenant).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ languages: ['fr'], default_language: 'fr' }),
      ),
    );
  });

  it('shows an error when creation fails and stays on the studio step', async () => {
    (createTenant as jest.Mock).mockRejectedValue(new Error('network error'));
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Could not create your account. Try again.')).toBeTruthy());
    expect(screen.queryByText('Connect WhatsApp')).toBeNull();
  });

  it('signs out when the close X is tapped before a tenant exists', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('✕'));
    });

    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
  });
});
