import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, fonts, radius } from '../theme';

// The posé circular initials avatar: a name-tinted disc with the
// customer's initials in Spectral, and an optional status dot in the
// bottom-right corner. Ported 1:1 from the prototype's conversation rows
// (47px) and reused at smaller sizes (contacts 42px, chat header 37px).

// One of four hues per customer, derived stably from the name so the
// colour stays consistent across renders without a backend field.
const TINTS = [
  { dim: colors.sageDim, hue: colors.sage },
  { dim: colors.clayDim, hue: colors.clay },
  { dim: colors.amberDim, hue: colors.amber },
  { dim: colors.blueDim, hue: colors.blue },
] as const;

export function avatarTint(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({
  name,
  size = 47,
  statusColor,
  statusRingColor = colors.s0,
  style,
  testID,
}: {
  name: string;
  size?: number;
  /** Draws a corner status dot (AI status) when provided. */
  statusColor?: string;
  /** Colour of the ring that separates the status dot from the background. */
  statusRingColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const tint = avatarTint(name);
  const dot = Math.round(size * 0.3);
  return (
    <View style={[{ width: size, height: size }, style]}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: radius.round,
          backgroundColor: tint.dim,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: Math.round(size * 0.34), fontFamily: fonts.serifSemibold, color: tint.hue }}>
          {initialsFor(name)}
        </Text>
      </View>
      {statusColor && (
        <View
          testID={testID}
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: dot,
            height: dot,
            borderRadius: radius.round,
            backgroundColor: statusColor,
            borderWidth: size * 0.053,
            borderColor: statusRingColor,
          }}
        />
      )}
    </View>
  );
}
