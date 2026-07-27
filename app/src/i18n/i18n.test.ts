import i18n, { resources, supportedLanguages, type AppLanguage } from './index';

describe('i18n', () => {
  it('loads a resource bundle for every supported language', () => {
    expect(supportedLanguages).toEqual(['en', 'fr', 'es', 'pt', 'ru']);
    for (const lng of supportedLanguages) {
      expect(i18n.hasResourceBundle(lng, 'translation')).toBe(true);
    }
  });

  it('resolves a known key in all five languages', () => {
    const expected: Record<AppLanguage, string> = {
      en: 'Inbox',
      fr: 'Messages',
      es: 'Mensajes',
      pt: 'Mensagens',
      ru: 'Входящие',
    };
    for (const lng of supportedLanguages) {
      expect(i18n.t('inbox', { lng })).toBe(expected[lng]);
    }
  });

  it('interpolates the prototype single-brace placeholders unchanged', () => {
    expect(i18n.t('onb_step', { lng: 'en', n: 3 })).toBe('Step 3 of 8');
    expect(i18n.t('conv_lang', { lng: 'fr', lang: 'anglais' })).toBe('Conversation en anglais');
  });

  it('picks the right plural form for counts 1/2/5 in English', () => {
    const t = (count: number) => i18n.t('new_msgs', { lng: 'en', count, n: count });
    expect(t(1)).toBe('1 new message');
    expect(t(2)).toBe('2 new messages');
    expect(t(5)).toBe('5 new messages');
  });

  it('picks the right plural form for counts 1/2/5 in Russian (one/few/many)', () => {
    const t = (count: number) => i18n.t('new_msgs', { lng: 'ru', count, n: count });
    expect(t(1)).toBe('1 новое сообщение');
    expect(t(2)).toBe('2 новых сообщения');
    expect(t(5)).toBe('5 новых сообщений');
  });

  it('keeps key parity across locales (ru differs only by CLDR plural forms)', () => {
    const keysOf = (lng: AppLanguage) => Object.keys(resources[lng].translation).sort();
    const enKeys = keysOf('en');
    expect(keysOf('fr')).toEqual(enKeys);
    expect(keysOf('es')).toEqual(enKeys);
    expect(keysOf('pt')).toEqual(enKeys);
    const enSet = new Set(enKeys);
    const ruKeys = keysOf('ru');
    const ruSet = new Set(ruKeys);
    expect(enKeys.filter((k) => !ruSet.has(k))).toEqual(['new_msgs_other']);
    expect(ruKeys.filter((k) => !enSet.has(k))).toEqual(['new_msgs_few', 'new_msgs_many']);
  });
});
