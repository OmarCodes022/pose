import { Text, TextInput, View } from 'react-native';
import { PressableScale } from '../../components/anim';
import { colors, em, fonts, radius } from '../../theme';
import { useOnboardingCopy } from './copy';
import { FieldLabel, fieldInput, PrimaryButton, StepIntro } from './shared';

// Step 1 - Basics: business name + the language multi-select chips. The
// first selected code is the default language and carries the sage Default
// tag; the picker never lets the last one be removed, so a default always
// remains (the prototype's toggle logic). No Back on this step.

// The design's onbLangChips, in its order.
export const LANGUAGE_OPTIONS: readonly { code: string; label: string }[] = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'it', label: 'Italiano' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية' },
  { code: 'ru', label: 'Русский' },
];

function LanguageChip({ label, selected, isDefault, onToggle }: { label: string; selected: boolean; isDefault: boolean; onToggle: () => void }) {
  const L = useOnboardingCopy();
  return (
    <PressableScale
      onPress={onToggle}
      accessibilityState={{ selected }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: radius.chip,
        borderWidth: 1,
        backgroundColor: selected ? colors.sageDim : colors.s1,
        borderColor: selected ? 'rgba(168,198,160,0.45)' : colors.line2,
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 13.5, color: selected ? colors.sage : colors.t2 }}>{label}</Text>
      {isDefault && (
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 9, letterSpacing: em(9, 0.05), textTransform: 'uppercase', color: colors.bg, backgroundColor: colors.sage, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6, overflow: 'hidden' }}>
          {L.default_tag}
        </Text>
      )}
    </PressableScale>
  );
}

export function StepBasics({
  businessName,
  onChangeBusinessName,
  languages,
  onToggleLanguage,
  error,
  busy,
  onNext,
  onSkip,
}: {
  businessName: string;
  onChangeBusinessName: (value: string) => void;
  languages: string[];
  onToggleLanguage: (code: string) => void;
  error: string | null;
  busy: boolean;
  onNext: () => void;
  onSkip: () => void;
}) {
  const L = useOnboardingCopy();
  return (
    <>
      <View style={{ flex: 1, paddingTop: 22 }}>
        <StepIntro hero kicker={L.kicker} title={L.title} why={L.sub} />

        <View style={{ marginTop: 22, gap: 20 }}>
          <View>
            <FieldLabel>{L.biz_name}</FieldLabel>
            <TextInput
              style={fieldInput}
              value={businessName}
              onChangeText={onChangeBusinessName}
              placeholder="Studio Léa"
              placeholderTextColor={colors.t3}
              accessibilityLabel={L.biz_name}
            />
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
                  onToggle={() => onToggleLanguage(option.code)}
                />
              ))}
            </View>
            <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.t3, marginTop: 9, lineHeight: 12 * 1.45 }}>{L.langs_help}</Text>
          </View>
        </View>

        {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
      </View>

      <PrimaryButton label={L.continue} onPress={onNext} busy={busy} />
      <PressableScale
        onPress={onSkip}
        disabled={busy}
        style={{ width: '100%', marginTop: 8, paddingVertical: 12, borderRadius: radius.input, backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}
      >
        <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 13.5, color: colors.t2 }}>{L.skip_step}</Text>
      </PressableScale>
    </>
  );
}
