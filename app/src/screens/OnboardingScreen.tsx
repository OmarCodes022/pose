import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createTenant } from '../api/onboarding';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, PulseGlow, Ring, ScreenIn } from '../components/anim';
import { colors, fonts, radius } from '../theme';

// Onboarding, ported 1:1 from the posé prototype (isOnboarding, step 0):
// the posé wordmark and step progress, a kicker + serif title, the
// business-name field and the language-chip picker. SPEC.md section 15
// Phase 4: the first thing a brand-new sign-up sees, since GET /tenant
// 403s with no tenant linked (RootNavigator gates on that). createTenant
// is unchanged; on success RootNavigator swaps straight to the app.

// Design copy (L.* English).
const L = {
  brand: 'posé',
  kicker: 'Welcome to posé',
  title: 'Let’s set up your studio',
  sub: 'A few basics and your AI receptionist is ready. Everything here is editable later.',
  biz_name: 'Business name',
  langs_q: 'Languages your AI speaks',
  langs_help: 'Pick every language you work in - the AI only ever writes in these. You can change this anytime in Settings.',
  default_tag: 'Default',
  continue: 'Continue',
} as const;

// The design's language chips (onbLangChips). The first selected code is
// the default language; the picker never lets the last one be removed, so
// a default is always present (matches the prototype's toggle logic).
const LANGUAGE_OPTIONS: readonly { code: string; label: string }[] = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'it', label: 'Italiano' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية' },
  { code: 'ru', label: 'Русский' },
];

// The design collects no timezone on this step; the backend requires one,
// so it is derived from the device rather than faked. Fallback keeps
// creation working if Intl has no zone (older engines / restricted Jest).
function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  } catch {
    return 'Europe/Paris';
  }
}

function FieldLabel({ children, gap = 7 }: { children: string; gap?: number }) {
  return (
    <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: gap }}>
      {children}
    </Text>
  );
}

const fieldInput = {
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: 12,
  paddingVertical: 13,
  paddingHorizontal: 14,
  fontSize: 14.5,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;

// A single toggleable language chip. Selected chips glow sage; the first
// selected one also carries the "Default" tag.
function LanguageChip({ label, selected, isDefault, onToggle }: { label: string; selected: boolean; isDefault: boolean; onToggle: () => void }) {
  return (
    <PressableScale
      onPress={onToggle}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: radius.lg,
        borderWidth: 1,
        backgroundColor: selected ? colors.sageDim : colors.s1,
        borderColor: selected ? 'rgba(168,198,160,0.45)' : colors.line2,
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 13.5, color: selected ? colors.sage : colors.t2 }}>{label}</Text>
      {isDefault && (
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 9, letterSpacing: 0.45, textTransform: 'uppercase', color: colors.bg, backgroundColor: colors.sage, paddingVertical: 2, paddingHorizontal: 6, borderRadius: radius.sm, overflow: 'hidden' }}>
          {L.default_tag}
        </Text>
      )}
    </PressableScale>
  );
}

export function OnboardingScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [businessName, setBusinessName] = useState('');
  // Ordered so the first entry is the default language (design semantics).
  const [languages, setLanguages] = useState<string[]>(['fr']);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timezone = useMemo(() => deviceTimezone(), []);

  function toggleLanguage(code: string) {
    setLanguages((current) => {
      const index = current.indexOf(code);
      if (index >= 0) {
        // Never remove the last language - a default must always remain.
        return current.length > 1 ? current.filter((c) => c !== code) : current;
      }
      return [...current, code];
    });
  }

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

    setIsSubmitting(true);
    try {
      await createTenant(client, {
        business_name: businessName.trim(),
        languages,
        default_language: languages[0],
        timezone,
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
            {/* Brand dot: expanding ring glow + a slow pulseGlow over the
                design's static sage box-shadow. */}
            <View style={{ width: 8, height: 8, alignItems: 'center', justifyContent: 'center' }}>
              <Ring color={colors.sage} borderWidth={1.5} duration={2600} />
              <PulseGlow duration={2000} min={0.55}>
                <View style={{ width: 8, height: 8, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }} />
              </PulseGlow>
            </View>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.tx }}>{L.brand}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 22, height: 5, borderRadius: 3, backgroundColor: colors.sage }} />
            <View style={{ width: 8, height: 5, borderRadius: 3, backgroundColor: colors.line2 }} />
          </View>
        </View>

        {/* Step body: scrIn entrance. */}
        <ScreenIn style={{ flex: 1, paddingTop: 22 }}>
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 1.54, textTransform: 'uppercase', color: colors.sage }}>{L.kicker}</Text>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 28, lineHeight: 28 * 1.12, marginTop: 10, color: colors.tx }}>{L.title}</Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 13.5 * 1.5, marginTop: 9, color: colors.t3 }}>{L.sub}</Text>

          <View style={{ marginTop: 22, gap: 20 }}>
            <View>
              <FieldLabel>{L.biz_name}</FieldLabel>
              <TextInput style={fieldInput} value={businessName} onChangeText={setBusinessName} placeholder="Studio Léa" placeholderTextColor={colors.t3} />
            </View>
            <View>
              <FieldLabel gap={9}>{L.langs_q}</FieldLabel>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {LANGUAGE_OPTIONS.map((option) => (
                  <LanguageChip
                    key={option.code}
                    label={option.label}
                    selected={languages.includes(option.code)}
                    isDefault={languages[0] === option.code}
                    onToggle={() => toggleLanguage(option.code)}
                  />
                ))}
              </View>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.t3, marginTop: 9, lineHeight: 12 * 1.45 }}>{L.langs_help}</Text>
            </View>
          </View>

          {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
        </ScreenIn>

        {/* Continue: scrIn entrance + press feedback. */}
        <ScreenIn delay={120}>
          <PressableScale
            onPress={() => void handleCreate()}
            disabled={isSubmitting}
            style={{ width: '100%', marginTop: 20, paddingVertical: 15, borderRadius: radius.xl, backgroundColor: colors.sage, opacity: isSubmitting ? 0.6 : 1, alignItems: 'center', justifyContent: 'center' }}
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.bg} />
            ) : (
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.bg }}>{L.continue}</Text>
            )}
          </PressableScale>
        </ScreenIn>
      </ScrollView>
    </View>
  );
}
