import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createTenant } from '../api/onboarding';
import { useApiClient } from '../api/useApiClient';
import { OnboardingScreen } from './OnboardingScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/onboarding');

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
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
  it('creates a tenant with the entered fields and invalidates the tenant query', async () => {
    (createTenant as jest.Mock).mockResolvedValue({ business_name: 'Chez Jamal' });
    const { invalidateSpy } = await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
      fireEvent.changeText(screen.getByPlaceholderText('fr, pt, es'), 'fr, en');
      fireEvent.changeText(screen.getByPlaceholderText('Europe/Paris'), 'Europe/Paris');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() =>
      expect(createTenant).toHaveBeenCalledWith(expect.anything(), {
        business_name: 'Chez Jamal',
        languages: ['fr', 'en'],
        default_language: 'fr',
        timezone: 'Europe/Paris',
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['tenant'] });
  });

  it('rejects a blank business name without calling createTenant', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Business name is required.')).toBeTruthy());
    expect(createTenant).not.toHaveBeenCalled();
  });

  it('rejects a default language not among the entered languages', async () => {
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
      fireEvent.changeText(screen.getByPlaceholderText('fr, pt, es'), 'fr');
      fireEvent.changeText(screen.getByPlaceholderText('fr'), 'en');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Default language must be one of the languages above.')).toBeTruthy());
    expect(createTenant).not.toHaveBeenCalled();
  });

  it('shows an error when creation fails', async () => {
    (createTenant as jest.Mock).mockRejectedValue(new Error('network error'));
    await renderOnboarding();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Studio Léa'), 'Chez Jamal');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Continue'));
    });

    await waitFor(() => expect(screen.getByText('Could not create your account. Try again.')).toBeTruthy());
  });
});
