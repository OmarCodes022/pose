import { Pressable, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

// The compact header AI kill-switch pill from the posé inbox: a coloured
// status dot (sage when on, with a static ring accent; amber when paused)
// plus a short label, all tinted to the active accent. Tapping it toggles
// the global AI pause. This replaces the old full-width kill-switch card.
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
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 7,
        paddingHorizontal: 11,
        borderRadius: 12,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: accent }}>
        {on && (
          <View
            style={{ position: 'absolute', top: -3, left: -3, right: -3, bottom: -3, borderRadius: 7, borderWidth: 1.5, borderColor: accent }}
          />
        )}
      </View>
      <Text style={{ fontSize: 12, fontFamily: fonts.bodyBold, letterSpacing: 0.24, color: accent }}>{label}</Text>
    </Pressable>
  );
}
