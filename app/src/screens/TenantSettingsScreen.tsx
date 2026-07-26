import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, Text, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchTenantSettings, updateTenantSettings, type AiPersonality, type TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { AnimatedToggle, FadeSlideIn, PressableScale } from '../components/anim';
import { SegmentedControl } from '../components/SegmentedControl';
import { colors, fonts, radius } from '../theme';

// AI & languages, ported 1:1 from the posé prototype (isBehavior screen):
// a back header, the read-only list of languages the AI speaks (with a
// "Default" badge), and the personality group (tone + message length
// segmented pickers with a length hint, plus tutoiement and emoji
// toggles - all saving on tap via the tenant API). Booking
// rules (confirmation window, timeouts, overbooking) and quiet hours are
// a separate design screen that does not exist yet - see BACKEND GAPS.
// All copy is the design's English strings; data is the real tenant API.

const L = {
  set_ai: 'AI & languages',
  ai_langs_title: 'Languages the AI speaks',
  ai_langs_sub: 'The AI never writes outside this list. One is the default.',
  lang_default: 'Default',
  personality: 'AI personality',
  tone: 'Tone',
  msg_length: 'Message length',
  tutoiement: 'Use "tu" (informal)',
  use_emoji: 'Occasional emoji',
} as const;

const TONE_OPTS = [
  { value: 'warm', label: 'Warm' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'direct', label: 'Direct' },
] as const;

const LENGTH_OPTS = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'detailed', label: 'Detailed' },
] as const;

const LENGTH_HINTS: Record<string, string> = {
  short: 'One or two lines. Best for quick booking replies.',
  medium: 'A short paragraph when context helps.',
  detailed: 'Fuller answers for prices, prep and policies.',
};

const LANG_LABELS: Record<string, string> = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  pt: 'Português',
  ru: 'Русский',
};

export function TenantSettingsScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const queryClient = useQueryClient();

  const queryKey = ['tenant'];
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => fetchTenantSettings(client) });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {/* Back header */}
      <View style={{ paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
        <PressableScale onPress={() => navigation.goBack()} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 27, color: colors.sage, lineHeight: 30 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
        </PressableScale>
        <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.set_ai}</Text>
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.sage} />
        </View>
      ) : isError || !data ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load settings.</Text>
        </View>
      ) : (
        <BehaviorForm settings={data} client={client} onSaved={() => void queryClient.invalidateQueries({ queryKey })} />
      )}
    </View>
  );
}

function BehaviorForm({
  settings,
  client,
  onSaved,
}: {
  settings: TenantSettings;
  client: ReturnType<typeof useApiClient>;
  onSaved: () => void;
}) {
  // Default to the design's shown baseline (Warm + Short) when the tenant has
  // never set these, so the pickers aren't blank. Any later interaction
  // persists the full personality (including these defaults) via persist().
  const [tone, setTone] = useState(settings.ai_personality?.tone ?? 'warm');
  const [length, setLength] = useState(settings.ai_personality?.length ?? 'short');
  const [tutoiement, setTutoiement] = useState(settings.ai_personality?.tutoiement ?? false);
  const [emoji, setEmoji] = useState(settings.ai_personality?.emoji ?? false);

  async function persist(next: Partial<AiPersonality>) {
    const ai_personality: AiPersonality = { tone, length, tutoiement, emoji, ...next };
    try {
      await updateTenantSettings(client, { ai_personality });
      onSaved();
    } catch {
      // Leave the optimistic change; the next fetch reconciles.
    }
  }

  function pickTone(value: string) {
    setTone(value);
    void persist({ tone: value });
  }

  function pickLength(value: string) {
    setLength(value);
    void persist({ length: value });
  }

  function toggleTutoiement() {
    const value = !tutoiement;
    setTutoiement(value);
    void persist({ tutoiement: value });
  }

  function toggleEmoji() {
    const value = !emoji;
    setEmoji(value);
    void persist({ emoji: value });
  }

  const lengthHint = LENGTH_HINTS[length ?? ''] ?? LENGTH_HINTS.short;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
      {/* Languages */}
      <FadeSlideIn delay={0}>
      <Text style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 4, fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.43, textTransform: 'uppercase', color: colors.t3 }}>
        {L.ai_langs_title}
      </Text>
      <Text style={{ paddingHorizontal: 18, paddingBottom: 6, fontSize: 12.5, color: colors.t3, lineHeight: 18, fontFamily: fonts.body }}>{L.ai_langs_sub}</Text>
      <View style={{ margin: 18, marginTop: 8, marginBottom: 20, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
        {settings.languages.map((code, i) => (
          <View
            key={code}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 13, paddingHorizontal: 15, borderBottomWidth: i < settings.languages.length - 1 ? 1 : 0, borderBottomColor: colors.line }}
          >
            <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: colors.sageDim, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, color: colors.sage }}>{code.toUpperCase()}</Text>
            </View>
            <Text style={{ flex: 1, fontSize: 14.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{LANG_LABELS[code] ?? code.toUpperCase()}</Text>
            {code === settings.default_language && (
              <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, letterSpacing: 0.42, textTransform: 'uppercase', color: colors.sage, backgroundColor: colors.sageDim, paddingVertical: 3, paddingHorizontal: 8, borderRadius: radius.sm }}>
                {L.lang_default}
              </Text>
            )}
          </View>
        ))}
      </View>
      </FadeSlideIn>

      {/* Personality */}
      <FadeSlideIn delay={70}>
      <Text style={{ paddingHorizontal: 18, paddingBottom: 8, fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 1.43, textTransform: 'uppercase', color: colors.t3 }}>{L.personality}</Text>
      <View style={{ marginHorizontal: 18, marginBottom: 20, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
        <PickerBlock label={L.tone}>
          <SegmentedControl testIDPrefix="tone" options={TONE_OPTS} value={tone} onChange={pickTone} />
        </PickerBlock>
        <PickerBlock label={L.msg_length}>
          <SegmentedControl testIDPrefix="length" options={LENGTH_OPTS} value={length} onChange={pickLength} />
          <Text style={{ fontSize: 11.5, color: colors.t3, lineHeight: 17, marginTop: 9, fontFamily: fonts.body }}>{lengthHint}</Text>
        </PickerBlock>
        <ToggleRow testID="tutoiement-toggle" label={L.tutoiement} value={tutoiement} onPress={toggleTutoiement} />
        <ToggleRow testID="emoji-toggle" label={L.use_emoji} value={emoji} onPress={toggleEmoji} last />
      </View>
      </FadeSlideIn>
    </ScrollView>
  );
}

function PickerBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ paddingTop: 13, paddingBottom: 14, paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx, marginBottom: 10 }}>{label}</Text>
      {children}
    </View>
  );
}

function ToggleRow({ label, value, onPress, testID, last }: { label: string; value: boolean; onPress: () => void; testID: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 15, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.line }}>
      <Text style={{ fontSize: 14, fontFamily: fonts.bodyMedium, color: colors.tx }}>{label}</Text>
      <AnimatedToggle testID={testID} value={value} onPress={onPress} />
    </View>
  );
}
