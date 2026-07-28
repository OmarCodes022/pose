import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { fetchTenantSettings, updateTenantSettings, type AiPersonality } from '../../api/tenant';
import { useApiClient } from '../../api/useApiClient';
import { colors, fonts, radius } from '../../theme';
import { useOnboardingCopy, type OnboardingCopy } from './copy';
import { BackSkipRow, CustomizeButton, FieldLabel, OptionPill, PrimaryButton, StepIntro } from './shared';

// Step 7 - AI & languages: a summary card of Tone / Message length /
// Languages (sage values), with Customize revealing the tone + length
// segmented pickers. Languages come from step 1's picks (tenant.languages)
// and are edited there or later in Settings, exactly like the prototype's
// summary row. Picks persist to tenant.ai_personality immediately.

// Option labels resolve per render from the copy hook (they follow the
// app language); the persisted values are the locale-free API codes.
const toneOpts = (L: OnboardingCopy) =>
  [
    { value: 'warm', label: L.tone_warm },
    { value: 'neutral', label: L.tone_neutral },
    { value: 'direct', label: L.tone_direct },
  ] as const;

const lengthOpts = (L: OnboardingCopy) =>
  [
    { value: 'short', label: L.len_short },
    { value: 'medium', label: L.len_medium },
    { value: 'detailed', label: L.len_detailed },
  ] as const;

function labelOf(opts: readonly { value: string; label: string }[], value: string): string {
  return opts.find((opt) => opt.value === value)?.label ?? opts[0].label;
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13.5, color: colors.t2 }}>{label}</Text>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13.5, color: colors.sage }}>{value}</Text>
    </View>
  );
}

export function StepAi({ onNext, onBack, onSkip }: { onNext: () => void; onBack: () => void; onSkip: () => void }) {
  const L = useOnboardingCopy();
  const TONE_OPTS = toneOpts(L);
  const LENGTH_OPTS = lengthOpts(L);
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });

  const [customizing, setCustomizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tone = data?.ai_personality?.tone ?? 'warm';
  const length = data?.ai_personality?.length ?? 'short';
  const langs = (data?.languages ?? []).map((code) => code.toUpperCase()).join(' · ');

  // Writes the whole personality object (the API stores it as one JSON
  // value), preserving the untouched fields - same as the settings screen.
  async function persist(next: Partial<AiPersonality>) {
    setError(null);
    const ai_personality: AiPersonality = {
      tone,
      length,
      tutoiement: data?.ai_personality?.tutoiement ?? true,
      emoji: data?.ai_personality?.emoji ?? true,
      ...next,
    };
    try {
      await updateTenantSettings(client, { ai_personality });
      void queryClient.invalidateQueries({ queryKey: ['tenant'] });
    } catch {
      setError(L.save_setting_error);
    }
  }

  return (
    <>
      <View style={{ flex: 1, paddingTop: 20 }}>
        <StepIntro kicker={L.ai_kicker} title={L.ai_title} why={L.ai_why} />

        <View style={{ marginTop: 18, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 11 }}>
          <SummaryRow label={L.tone} value={labelOf(TONE_OPTS, tone)} />
          <SummaryRow label={L.msg_length} value={labelOf(LENGTH_OPTS, length)} />
          <SummaryRow label={L.ai_langs} value={langs} />
        </View>

        {customizing && (
          <View style={{ marginTop: 14 }}>
            <FieldLabel gap={8}>{L.tone}</FieldLabel>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              {TONE_OPTS.map((opt) => (
                <OptionPill key={opt.value} label={opt.label} on={tone === opt.value} onPress={() => void persist({ tone: opt.value })} padV={9} rad={10} size={12.5} />
              ))}
            </View>
            <View style={{ marginTop: 14 }}>
              <FieldLabel gap={8}>{L.msg_length}</FieldLabel>
            </View>
            <View style={{ flexDirection: 'row', gap: 7 }}>
              {LENGTH_OPTS.map((opt) => (
                <OptionPill key={opt.value} label={opt.label} on={length === opt.value} onPress={() => void persist({ length: opt.value })} padV={9} rad={10} size={12.5} />
              ))}
            </View>
          </View>
        )}

        {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
      </View>

      {customizing ? (
        <PrimaryButton label={L.continue} onPress={onNext} />
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PrimaryButton flex label={L.looks_good} onPress={onNext} />
          <CustomizeButton onPress={() => setCustomizing(true)} />
        </View>
      )}
      <BackSkipRow onBack={onBack} onSkip={onSkip} />
    </>
  );
}
