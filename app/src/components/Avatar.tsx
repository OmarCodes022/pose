import { Text, View } from 'react-native';
import { colors, fonts, radius } from '../theme';

// Circular tinted initials avatar - the shared posé visual language used
// across the inbox and conversation header. The design assigns one of four
// hues per customer; we derive a stable hue from the name so it stays
// consistent across renders without a backend field.
const TINTS = [
  { dim: colors.sageDim, hue: colors.sage },
  { dim: colors.clayDim, hue: colors.clay },
  { dim: colors.amberDim, hue: colors.amber },
  { dim: colors.blueDim, hue: colors.blue },
] as const;

export function tintFor(name: string): (typeof TINTS)[number] {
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

export interface AvatarProps {
  name: string;
  size?: number;
  fontSize?: number;
}

export function Avatar({ name, size = 37, fontSize }: AvatarProps) {
  const tint = tintFor(name);
  return (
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
      <Text style={{ fontFamily: fonts.serifSemibold, fontSize: fontSize ?? Math.round(size * 0.38), color: tint.hue }}>
        {initialsFor(name)}
      </Text>
    </View>
  );
}
