import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { TenantSettings } from '../api/tenant';
import i18n, { supportedLanguages, type AppLanguage } from './index';

// Keeps the UI language in step with the tenant's app_locale (the App
// language picked in Settings). The tenant query is owned by
// SignedInRouter / the settings screens (queryKey ['tenant']); this hook
// never fetches - it just watches the cache, so it stays inert while
// signed out and reacts the moment the tenant loads or is patched.
// Mounted once from App.tsx, inside the QueryClientProvider.

function isSupported(locale: string): locale is AppLanguage {
  return (supportedLanguages as readonly string[]).includes(locale);
}

export function useLocaleSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const apply = () => {
      const tenant = queryClient.getQueryData<TenantSettings>(['tenant']);
      const locale = tenant?.app_locale;
      // Unknown locales keep the current language (en renders by default);
      // never hand i18next a language it has no bundle for.
      if (locale && isSupported(locale) && locale !== i18n.language) {
        void i18n.changeLanguage(locale);
      }
    };

    apply();
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.query.queryKey[0] === 'tenant') apply();
    });
  }, [queryClient]);
}
