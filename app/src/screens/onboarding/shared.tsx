import type { ReactNode } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { PressableScale } from '../../components/anim';
import { colors, em, fonts, radius } from '../../theme';
import { useOnboardingCopy } from './copy';

// Shared pieces of the onboarding wizard, each carrying the exact values
// from the prototype's onboarding step markup.

// Kicker (11px .14em sage) + Spectral title + explanatory paragraph.
// Step 1 is the "hero" variant: 28px title (lh 1.12, mt 10) and a 13.5px
// sub (lh 1.5); every other step is 26px (lh 1.15, mt 9) with the
// load-bearing 13px t3 paragraph at line-height 1.55.
export function StepIntro({ kicker, title, why, hero = false }: { kicker: string; title: string; why: string; hero?: boolean }) {
  const titleSize = hero ? 28 : 26;
  return (
    <View>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: em(11, 0.14), textTransform: 'uppercase', color: colors.sage }}>
        {kicker}
      </Text>
      <Text style={{ fontFamily: fonts.serifMedium, fontSize: titleSize, lineHeight: titleSize * (hero ? 1.12 : 1.15), marginTop: hero ? 10 : 9, color: colors.tx }}>
        {title}
      </Text>
      <Text style={{ fontFamily: fonts.body, fontSize: hero ? 13.5 : 13, lineHeight: hero ? 13.5 * 1.5 : 13 * 1.55, marginTop: 9, color: colors.t3 }}>
        {why}
      </Text>
    </View>
  );
}

// The recurring 11px uppercase field label (margin-bottom varies).
export function FieldLabel({ children, gap = 7 }: { children: string; gap?: number }) {
  return (
    <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: em(11, 0.05), textTransform: 'uppercase', color: colors.t3, marginBottom: gap }}>
      {children}
    </Text>
  );
}

// Input fill shared by the wizard's text fields (font size varies: 14.5
// on step 1, 14 on step 4 - pass it per use).
export const fieldInput = {
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: radius.input,
  paddingVertical: 13,
  paddingHorizontal: 14,
  fontSize: 14.5,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;

// Primary CTA: sage fill, #141310 text, 15/700, padding 15, radius 14.
export function PrimaryButton({ label, onPress, flex, busy, disabled }: { label: string; onPress: () => void; flex?: boolean; busy?: boolean; disabled?: boolean }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || busy}
      style={{ flex: flex ? 1 : undefined, width: flex ? undefined : '100%', paddingVertical: 15, borderRadius: radius.card, backgroundColor: colors.sage, opacity: disabled ? 0.6 : 1, alignItems: 'center', justifyContent: 'center' }}
    >
      {busy ? <ActivityIndicator color={colors.bg} /> : <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.bg }}>{label}</Text>}
    </PressableScale>
  );
}

// The Customize side button: s1 fill, line2 border, 14/600, padding 15x18.
export function CustomizeButton({ onPress }: { onPress: () => void }) {
  const L = useOnboardingCopy();
  return (
    <PressableScale
      onPress={onPress}
      style={{ paddingVertical: 15, paddingHorizontal: 18, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.tx }}>{L.customize}</Text>
    </PressableScale>
  );
}

const secondaryText = { fontFamily: fonts.bodySemibold, fontSize: 13.5, color: colors.t2 } as const;

// The bordered secondary row under every footer: `‹ Back` (auto width,
// padding 12x17) + `Skip for now` (flex 1, padding 12) - both clearly
// visible bordered buttons, never faint text. Step 1 passes no onBack.
export function BackSkipRow({ onBack, onSkip, skipLabel }: { onBack?: () => void; onSkip: () => void; skipLabel?: string }) {
  const L = useOnboardingCopy();
  const skip = skipLabel ?? L.skip_step;
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
      {onBack && (
        <PressableScale
          onPress={onBack}
          accessibilityLabel={L.back}
          style={{ paddingVertical: 12, paddingHorizontal: 17, borderRadius: radius.input, backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={secondaryText}>‹ {L.back}</Text>
        </PressableScale>
      )}
      <PressableScale
        onPress={onSkip}
        style={{ flex: 1, paddingVertical: 12, borderRadius: radius.input, backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={secondaryText}>{skip}</Text>
      </PressableScale>
    </View>
  );
}

// One option in an inline segmented picker (steps 5 and 7). Geometry
// differs per step - rules: padding 8x4 / radius 9 / 12px; AI: padding
// 9x4 / radius 10 / 12.5px - so it is parameterised.
export function OptionPill({ label, on, onPress, padV, rad, size, testID }: { label: string; on: boolean; onPress: () => void; padV: number; rad: number; size: number; testID?: string }) {
  return (
    <PressableScale
      onPress={onPress}
      testID={testID}
      accessibilityState={{ selected: on }}
      style={{
        flex: 1,
        paddingVertical: padV,
        paddingHorizontal: 4,
        borderRadius: rad,
        backgroundColor: on ? colors.sageDim : colors.field,
        borderWidth: 1,
        borderColor: on ? 'rgba(168,198,160,0.45)' : colors.line2,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemibold, fontSize: size, color: on ? colors.sage : colors.t2 }}>{label}</Text>
    </PressableScale>
  );
}

// Card shell used by the read-only lists (steps 2 and 3): s1 fill, hairline
// border, radius 14, children divided by hairlines.
export function ListCard({ children }: { children: ReactNode }) {
  return (
    <View style={{ marginTop: 18, borderRadius: radius.card, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
      {children}
    </View>
  );
}

// Loading / failure placeholders for the steps that read real tenant data.
// The prototype has no such states (demo data is instant); these follow the
// app's established ActivityIndicator / quiet-error pattern.
export function StepLoading() {
  return (
    <View style={{ paddingVertical: 36, alignItems: 'center' }}>
      <ActivityIndicator color={colors.sage} />
    </View>
  );
}

export function StepLoadError({ text }: { text: string }) {
  return (
    <View style={{ paddingVertical: 30, alignItems: 'center' }}>
      <Text style={{ fontFamily: fonts.body, fontSize: 13, color: colors.t2 }}>{text}</Text>
    </View>
  );
}
