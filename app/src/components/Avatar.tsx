import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from '../theme';

// The posé customer avatar. With no photo it shows a neutral photo
// placeholder — a person silhouette (head + shoulders) in a muted tone on
// a subtle surface disc — rather than coloured initials. Pass `photoUrl`
// to fill the circle with the customer's picture. An optional status dot
// (AI status) sits in the bottom-right corner. Sizes: rows 47, contacts
// 42, chat header 37.

// One of four hues per customer, derived stably from the name. The default
// avatar no longer tints itself, but a few screens still tint their own
// name-initial chips, so these helpers stay exported.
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

// Neutral person silhouette drawn with Views (no SVG in this app): a head
// circle above a semicircular shoulders dome, clipped by the round frame.
function Silhouette({ size }: { size: number }) {
  const head = size * 0.3;
  const shoulders = size * 0.62;
  return (
    <View style={{ height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View style={{ width: head, height: head, borderRadius: radius.round, backgroundColor: colors.t3 }} />
      <View
        style={{
          width: shoulders,
          height: shoulders / 2,
          marginTop: size * 0.08,
          borderTopLeftRadius: shoulders / 2,
          borderTopRightRadius: shoulders / 2,
          backgroundColor: colors.t3,
        }}
      />
    </View>
  );
}

export function Avatar({
  name,
  photoUrl,
  size = 47,
  statusColor,
  statusRingColor = colors.s0,
  style,
  testID,
}: {
  name: string;
  /** Customer photo. When set it fills the circle; otherwise a neutral placeholder is drawn. */
  photoUrl?: string | null;
  size?: number;
  /** Draws a corner status dot (AI status) when provided. */
  statusColor?: string;
  /** Colour of the ring that separates the status dot from the background. */
  statusRingColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const dot = Math.round(size * 0.3);
  return (
    <View style={[{ width: size, height: size }, style]} accessibilityLabel={name}>
      {photoUrl ? (
        <Image
          testID="avatar-photo"
          source={{ uri: photoUrl }}
          resizeMode="cover"
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      ) : (
        <View
          testID="avatar-placeholder"
          style={{
            width: size,
            height: size,
            borderRadius: radius.round,
            backgroundColor: colors.s2,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <Silhouette size={size} />
        </View>
      )}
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
