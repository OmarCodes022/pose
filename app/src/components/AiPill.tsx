import { Animated, Pressable, Text, View } from 'react-native';
import { colors, em, fonts, radius } from '../theme';
import { Ring, usePressScale } from './anim';

// The compact header AI pill from the posé inbox, with the design's three
// states (renderVals: killAccent / killIconBg / killBorder / killPill):
//   on          -> sage dot wearing the expanding `ring` halo (2.4s)
//   paused      -> amber, plain dot
//   unavailable -> danger, plain dot (AI blocked; the tap routes to setup)
// The halo appears ONLY in the `on` state - never on paused/unavailable.
export type AiPillState = 'on' | 'paused' | 'unavailable';

const ACCENT: Record<AiPillState, string> = {
  on: colors.sage,
  paused: colors.amber,
  unavailable: colors.danger,
};

// killIconBg / killBorder are written inline in the prototype (.18 tints of
// sage/amber, .16/.32 of danger); only the danger border has a token.
const BG: Record<AiPillState, string> = {
  on: 'rgba(168,198,160,0.18)',
  paused: 'rgba(226,192,138,0.18)',
  unavailable: 'rgba(229,143,130,0.16)',
};
const BORDER: Record<AiPillState, string> = {
  on: 'rgba(168,198,160,0.3)',
  paused: 'rgba(226,192,138,0.3)',
  unavailable: colors.dangerBorder,
};

export function AiPill({
  state,
  label,
  onPress,
  disabled,
  testID,
}: {
  state: AiPillState;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const accent = ACCENT[state];
  const press = usePressScale({ scale: 0.94 });
  return (
    <Pressable onPress={onPress} onPressIn={press.onPressIn} onPressOut={press.onPressOut} disabled={disabled} testID={testID}>
      <Animated.View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 7,
            paddingVertical: 7,
            paddingHorizontal: 11,
            borderRadius: radius.input,
            backgroundColor: BG[state],
            borderWidth: 1,
            borderColor: BORDER[state],
          },
          press.style,
        ]}
      >
        <View style={{ width: 8, height: 8, borderRadius: radius.round, backgroundColor: accent }}>
          {state === 'on' && (
            <Ring
              testID="ai-pill-ring"
              color={accent}
              borderWidth={1.5}
              duration={2400}
              style={{ position: 'absolute', top: -3, left: -3, right: -3, bottom: -3 }}
            />
          )}
        </View>
        <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, letterSpacing: em(12, 0.02), color: accent }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}
