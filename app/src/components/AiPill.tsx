import { Animated, Pressable, Text, View } from 'react-native';
import { colors, fonts } from '../theme';
import { Ring, usePressScale } from './anim';

// The compact header AI kill-switch pill from the posé inbox: a coloured
// status dot (sage when on, with an expanding `ring` accent that pulses
// out; amber when paused) plus a short label, all tinted to the active
// accent. Tapping it toggles the global AI pause. This replaces the old
// full-width kill-switch card.
export function AiPill({
  on,
  label,
  onPress,
  disabled,
  testID,
}: {
  on: boolean;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const accent = on ? colors.sage : colors.amber;
  const bg = on ? 'rgba(168,198,160,0.18)' : 'rgba(226,192,138,0.18)';
  const border = on ? 'rgba(168,198,160,0.3)' : 'rgba(226,192,138,0.3)';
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
            borderRadius: 12,
            backgroundColor: bg,
            borderWidth: 1,
            borderColor: border,
          },
          press.style,
        ]}
      >
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: accent }}>
          {on && (
            <Ring
              color={accent}
              borderWidth={1.5}
              duration={2400}
              style={{ position: 'absolute', top: -3, left: -3, right: -3, bottom: -3 }}
            />
          )}
        </View>
        <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, letterSpacing: 0.24, color: accent }}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}
