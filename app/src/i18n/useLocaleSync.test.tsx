import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react-native';
import i18n from './index';
import { useLocaleSync } from './useLocaleSync';

// The hook only watches the ['tenant'] query cache, so the harness is a
// bare component inside a QueryClientProvider - no navigation, no auth.
function Harness() {
  useLocaleSync();
  return null;
}

describe('useLocaleSync', () => {
  afterEach(async () => {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  it('applies a cached app_locale on mount', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['tenant'], { app_locale: 'pt' });

    await render(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>,
    );
    expect(i18n.language).toBe('pt');
  });

  it('follows tenant updates and ignores unsupported locales', async () => {
    const queryClient = new QueryClient();
    await render(
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>,
    );
    expect(i18n.language).toBe('en');

    await act(async () => {
      queryClient.setQueryData(['tenant'], { app_locale: 'fr' });
    });
    expect(i18n.language).toBe('fr');

    // An app_locale the app has no bundle for keeps the current language.
    await act(async () => {
      queryClient.setQueryData(['tenant'], { app_locale: 'de' });
    });
    expect(i18n.language).toBe('fr');

    await act(async () => {
      queryClient.setQueryData(['tenant'], { app_locale: 'en' });
    });
    expect(i18n.language).toBe('en');
  });
});
