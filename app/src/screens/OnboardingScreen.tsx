import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createTenant } from '../api/onboarding';
import { useApiClient } from '../api/useApiClient';
import { colors, fonts, radius } from '../theme';

// Onboarding, ported 1:1 from the posé prototype (isOnboarding, step 0):
// the posé wordmark and step progress, a kicker + serif title, and the
// business-setup fields. SPEC.md section 15 Phase 4: the first thing a
// brand-new sign-up sees, since GET /tenant 403s with no tenant linked
// (RootNavigator gates on that). createTenant is unchanged; on success
// RootNavigator swaps straight to the app.

// Design copy (L.* English).
const L = {
  brand: 'posé',
  kicker: 'Welcome to posé',
  title: 'Let’s set up your studio',
  sub: 'A few basics and your AI receptionist is ready. Everything here is editable later.',
  biz_name: 'Business name',
  spoken_langs: 'Languages you speak',
  default_lang: 'Default language',
  timezone: 'Timezone',
  step: 'Step 1 of 2',
  continue: 'Continue',
} as const;

function FieldLabel({ children }: { children: string }) {
  return (
    <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: 6 }}>
      {children}
    </Text>
  );
}

const fieldInput = {
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: radius.xl,
  paddingVertical: 13,
  paddingHorizontal: 14,
  fontSize: 14.5,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;

export function OnboardingScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [businessName, setBusinessName] = useState('');
  const [languagesInput, setLanguagesInput] = useState('fr');
  const [defaultLanguage, setDefaultLanguage] = useState('fr');
  const [timezone, setTimezone] = useState('Europe/Paris');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const languages = languagesInput
    .split(',')
    .map((language) => language.trim())
    .filter(Boolean);

  async function handleCreate() {
    setError(null);
    if (!businessName.trim()) {
      setError('Business name is required.');
      return;
    }
    if (languages.length === 0) {
      setError('At least one language is required.');
      return;
    }
    if (!languages.includes(defaultLanguage.trim())) {
      setError('Default language must be one of the languages above.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTenant(client, {
        business_name: businessName.trim(),
        languages,
        default_language: defaultLanguage.trim(),
        timezone: timezone.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } catch {
      setError('Could not create your account. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: insets.bottom + 22, paddingHorizontal: 20, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Brand + step progress */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }} />
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.tx }}>{L.brand}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 22, height: 5, borderRadius: 3, backgroundColor: colors.sage }} />
            <View style={{ width: 8, height: 5, borderRadius: 3, backgroundColor: colors.line2 }} />
          </View>
        </View>

        {/* Step body */}
        <View style={{ flex: 1, paddingTop: 22 }}>
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 1.54, textTransform: 'uppercase', color: colors.sage }}>{L.kicker}</Text>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 28, lineHeight: 28 * 1.12, marginTop: 10, color: colors.tx }}>{L.title}</Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 13.5 * 1.5, marginTop: 9, color: colors.t3 }}>{L.sub}</Text>

          <View style={{ marginTop: 22, gap: 14 }}>
            <View>
              <FieldLabel>{L.biz_name}</FieldLabel>
              <TextInput style={fieldInput} value={businessName} onChangeText={setBusinessName} placeholder="Studio Léa" placeholderTextColor={colors.t3} />
            </View>
            <View>
              <FieldLabel>{L.spoken_langs}</FieldLabel>
              <TextInput style={fieldInput} value={languagesInput} onChangeText={setLanguagesInput} placeholder="fr, pt, es" placeholderTextColor={colors.t3} autoCapitalize="none" />
            </View>
            <View style={{ flexDirection: 'row', gap: 11 }}>
              <View style={{ flex: 1 }}>
                <FieldLabel>{L.default_lang}</FieldLabel>
                <TextInput style={fieldInput} value={defaultLanguage} onChangeText={setDefaultLanguage} placeholder="fr" placeholderTextColor={colors.t3} autoCapitalize="none" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldLabel>{L.timezone}</FieldLabel>
                <TextInput style={fieldInput} value={timezone} onChangeText={setTimezone} placeholder="Europe/Paris" placeholderTextColor={colors.t3} autoCapitalize="none" />
              </View>
            </View>
          </View>

          {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
        </View>

        {/* Footer */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginTop: 20 }}>
          <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.t3 }}>{L.step}</Text>
          <Pressable
            onPress={() => void handleCreate()}
            disabled={isSubmitting}
            style={{ flex: 1, maxWidth: 200, paddingVertical: 15, borderRadius: radius.xl, backgroundColor: colors.sage, opacity: isSubmitting ? 0.6 : 1, alignItems: 'center', justifyContent: 'center' }}
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.bg} />
            ) : (
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.bg }}>{L.continue}</Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
