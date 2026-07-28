// Hermes (the JS engine on Expo 57 / RN 0.86) still ships no
// Intl.PluralRules - its Intl covers Collator/DateTimeFormat/NumberFormat
// only (facebook/hermes#1462) - and i18next resolves the v4 plural
// suffixes (new_msgs_one/_few/_many) through Intl.PluralRules. This
// polyfill is conditional: a no-op where the native API is complete
// (Node/Jest), installing itself only on engines that lack it.
import 'intl-pluralrules';

import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './en.json';
import es from './es.json';
import fr from './fr.json';
import pt from './pt.json';
import ru from './ru.json';

export const supportedLanguages = ['en', 'fr', 'es', 'pt', 'ru'] as const;
export type AppLanguage = (typeof supportedLanguages)[number];

export const resources = {
  en: { translation: en },
  fr: { translation: fr },
  es: { translation: es },
  pt: { translation: pt },
  ru: { translation: ru },
} as const;

const i18n = createInstance();

i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: [...supportedLanguages],
  interpolation: {
    // The prototype copy uses single-brace placeholders ({n}, {lang}, {ch},
    // {info}) and the resource strings are kept verbatim, so interpolation
    // is configured to match them instead of i18next's default {{...}}.
    prefix: '{',
    suffix: '}',
    escapeValue: false, // React escapes rendered output itself
  },
});

export default i18n;
