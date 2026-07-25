import { View } from 'react-native';
import { colors, radius } from '../theme';

// CSS-drawn icons ported 1:1 from the posé prototype. RN has no inline
// SVG here, so each glyph is a tiny composition of Views, matching the
// design's exact sizes/strokes. Channel glyphs carry their own tinted
// 16px chip; the line glyphs (search, message) take a colour + size.

// WhatsApp channel chip: sage-tinted rounded square with a speech-bubble
// outline (bottom-left corner squared, like the prototype).
export function WhatsAppGlyph() {
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 5,
        backgroundColor: colors.sageDim,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: 8,
          height: 7,
          borderWidth: 1.4,
          borderColor: colors.sage,
          borderRadius: 3,
          borderBottomLeftRadius: 1,
        }}
      />
    </View>
  );
}

// SMS channel chip: blue-tinted rounded square with three dots.
export function SmsGlyph() {
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 5,
        backgroundColor: colors.blueDim,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.2,
      }}
    >
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: 1.6, height: 1.6, borderRadius: radius.round, backgroundColor: colors.blue }} />
      ))}
    </View>
  );
}

// Magnifier. `size` scales the whole glyph; strokes stay proportional.
export function SearchGlyph({ color = colors.t3, size = 15 }: { color?: string; size?: number }) {
  const ring = size * 0.73;
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ width: ring, height: ring, borderWidth: 2, borderColor: color, borderRadius: radius.round }} />
      <View
        style={{
          position: 'absolute',
          right: -1,
          bottom: -1,
          width: size * 0.4,
          height: 2,
          backgroundColor: color,
          borderRadius: 1,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

// Speech-bubble outline used inside the compose FAB (bottom-left corner
// squared to match the design).
export function MessageGlyph({ color = colors.bg, size = 21 }: { color?: string; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size * 0.9,
        borderWidth: 2.4,
        borderColor: color,
        borderRadius: 6,
        borderBottomLeftRadius: 2,
      }}
    />
  );
}
