# i18n

App copy for posé in five locales: `en` (default), `fr`, `es`, `pt`, `ru`.

The five JSON files are extracted from the design prototype
(`design_handoff_pose/pose-prototype.dc.html`, the `L_EN` ... `L_RU` objects).
Key names mirror the prototype exactly (flat snake_case) and the strings are
byte-exact, including typography (curly quotes, `…`, `·`), with two
deliberate exceptions:

- **House style renders em dashes as hyphens.** Keys consumed by wired
  screens (`login_*`, `signin_*`, the onboarding set, ...) carry that
  conversion in all five files; keys not yet wired keep the prototype's
  dashes until their own wiring pass.
- **`app_`-prefixed keys are app-only additions** (errors, loaders,
  honesty notes) with no design counterpart, translated by hand in the
  same register as the surrounding design copy.

Otherwise do not "fix" or reword copy here without a matching change in
the design source.

## Setup

`index.ts` initializes i18next with all five bundles, `lng: 'en'`,
`fallbackLng: 'en'`. Importing it anywhere initializes the instance.

Interpolation is configured with **single-brace** prefix/suffix because the
prototype strings use `{n}`, `{lang}`, `{ch}`, `{info}` placeholders and are
kept unchanged. Write `t('onb_step', { n: 3 })`, not `{{n}}`.

## Plurals

The prototype's unread-divider copy was its only key with real
singular/plural variants (`new_msgs`, `new_msg_one`, plus `new_msgs_few` in
Russian; the picker lived in `renderVals()`). It is restructured into
i18next v4 plural-suffix form under the base key `new_msgs`:

| Locale | Keys |
|---|---|
| en, fr, es, pt | `new_msgs_one`, `new_msgs_other` |
| ru | `new_msgs_one`, `new_msgs_few`, `new_msgs_many` |

Always call it with `count` (drives plural selection) and `n` (fills the
placeholder): `t('new_msgs', { count: n, n })`. There is no bare `new_msgs`
key anymore.

Every other key that takes `{n}` (`autoreply`, `needs_summary`, `onb_svc_ok`,
`wa_expires`, `onb_step`) has a single form in the prototype in all five
languages and was kept as-is.

## Consuming from screens

```tsx
import { useTranslation } from 'react-i18next';

const { t } = useTranslation();
<Text>{t('take_over')}</Text>
<Text>{t('new_msgs', { count: unread, n: unread })}</Text>
```

`App.tsx` does the one-time side-effect import of this directory (and
`jest.setup.js` mirrors it for tests, so any screen test gets English by
default). Wired so far: Login, Sign-in, the onboarding wizard (via
`screens/onboarding/copy.ts`'s `useOnboardingCopy`), and the tab bar.

## Language selection

`useLocaleSync.ts` (mounted once in `App.tsx`) watches the `['tenant']`
query and applies `app_locale` through `i18n.changeLanguage(...)`;
unsupported locales are ignored. Note the distinction the
product itself makes (see the `applang_sub` and `ai_langs_sub` strings): the
**app language** is what the provider sees in the UI, and is separate from
the **languages the AI writes in** to clients, which are a per-tenant
whitelist configured in Settings.

## Runtime notes

- i18next v4 plural selection relies on `Intl.PluralRules`. Node/Jest have
  it, but Hermes (Expo 57 / RN 0.86) does not (facebook/hermes#1462), so
  `index.ts` imports the conditional `intl-pluralrules` polyfill first - a
  no-op wherever the native API is complete.
- `new_msgs_one` keeps the prototype's literal strings ("1 new message",
  "1 новое сообщение"). CLDR maps Russian 21, 31, ... to the "one" category,
  so such counts would render the literal "1" string. The prototype's own
  picker had the mirror-image quirk (21 rendered the "many" form). Kept
  byte-exact on purpose; flag for a copy pass if unread counts above 20
  matter.
