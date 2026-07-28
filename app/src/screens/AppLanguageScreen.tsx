import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { FadeSlideIn, PressableScale } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// App language (isApplang): picks the app's UI locale (tenant.app_locale)
// for the provider - not the languages the AI writes to clients. Title
// and sub come from the i18n resources (design applang_title/applang_sub).

// Endonym + English name shown for each option - locale-invariant by
// design (the prototype's appLangList hardcodes them outside its L
// objects, same as SettingsScreen's LANG_LABELS).
const LANGS = [
  { code: 'en', label: 'English', sub: 'English' },
  { code: 'fr', label: 'Français', sub: 'French' },
  { code: 'es', label: 'Español', sub: 'Spanish' },
  { code: 'pt', label: 'Português', sub: 'Portuguese' },
  { code: 'ru', label: 'Русский', sub: 'Russian' },
] as const;

export function AppLanguageScreen() {
  const { t } = useTranslation();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const [submitting, setSubmitting] = useState(false);
  const current = data?.app_locale;

  async function select(code: string) {
    if (submitting || code === current) return;
    setSubmitting(true);
    try {
      await updateTenantSettings(client, { app_locale: code });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={t('applang_title')} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <FadeSlideIn delay={0}>
          <Text style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6, fontSize: 12.5, color: colors.t3, lineHeight: 18.75, fontFamily: fonts.body }}>{t('applang_sub')}</Text>
        </FadeSlideIn>
        <View style={{ marginHorizontal: 18, marginTop: 8, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          {LANGS.map((lang, i) => {
            const selected = lang.code === current;
            return (
              <FadeSlideIn key={lang.code} delay={60 + i * 45}>
                <PressableScale
                  testID={`lang-${lang.code}`}
                  accessibilityState={{ selected }}
                  onPress={() => void select(lang.code)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 15, backgroundColor: selected ? colors.sageDim : 'transparent', borderBottomWidth: 1, borderBottomColor: colors.line }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontFamily: fonts.bodySemibold, color: colors.tx }}>{lang.label}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>{lang.sub}</Text>
                  </View>
                  {selected && <Text style={{ fontSize: 16, fontFamily: fonts.bodyBold, color: colors.sage }}>✓</Text>}
                </PressableScale>
              </FadeSlideIn>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
