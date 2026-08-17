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

// Calendar glyph: a rounded body with a coloured header strip + two binding
// tabs, tinted by `color`. Used by the in-chat "Book a session" entry points.
export function CalendarGlyph({ color = colors.sage, size = 16 }: { color?: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'flex-end' }}>
      <View style={{ position: 'absolute', top: 0, flexDirection: 'row', gap: size * 0.28 }}>
        <View style={{ width: 1.6, height: size * 0.22, borderRadius: 1, backgroundColor: color }} />
        <View style={{ width: 1.6, height: size * 0.22, borderRadius: 1, backgroundColor: color }} />
      </View>
      <View style={{ width: size * 0.82, height: size * 0.72, borderWidth: 1.5, borderColor: color, borderRadius: 3, overflow: 'hidden' }}>
        <View style={{ height: size * 0.2, backgroundColor: color }} />
      </View>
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

// Microphone: 8x12 rounded body over a 12x5 open arc (the composer's
// record button when the input is empty; design draws it in CSS).
export function MicGlyph({ color = colors.bg }: { color?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 1.5 }}>
      <View style={{ width: 8, height: 12, borderRadius: 4, backgroundColor: color }} />
      <View
        style={{
          width: 12,
          height: 5,
          borderWidth: 1.6,
          borderColor: color,
          borderTopWidth: 0,
          borderBottomLeftRadius: 6,
          borderBottomRightRadius: 6,
        }}
      />
    </View>
  );
}

// Map-pin teardrop (border-radius 50% 50% 50% 0, rotated -45deg) with an
// inner dot. Used by the location card (22px clay) and the approval card's
// address note (19px blue).
export function MapPinGlyph({
  size,
  color,
  dotColor,
  shadow = false,
  outline = false,
}: {
  size: number;
  color: string;
  dotColor: string;
  shadow?: boolean;
  /** Stroke-only teardrop (attach sheet) instead of the filled pin. */
  outline?: boolean;
}) {
  const dot = Math.round(size * 0.32);
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: outline ? 'transparent' : color,
        borderWidth: outline ? 2 : 0,
        borderColor: color,
        borderTopLeftRadius: size / 2,
        borderTopRightRadius: size / 2,
        borderBottomRightRadius: size / 2,
        transform: [{ rotate: '-45deg' }],
        alignItems: 'center',
        justifyContent: 'center',
        ...(shadow ? { boxShadow: '0 3px 8px rgba(0,0,0,0.4)' } : null),
      }}
    >
      <View style={{ width: dot, height: dot, borderRadius: radius.round, backgroundColor: dotColor, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}

// Small solid teardrop (border-radius 50% 50% 50% 0, rotated -45deg), no
// inner dot - the address/zone marker used across the structured-address
// screens (settings preview card, onboarding zone chip, booking detail row,
// history rows). `opacity` matches the design's per-use fade (e.g. history
// rows draw it at .75).
export function TeardropDot({ size, color, opacity = 1 }: { size: number; color: string; opacity?: number }) {
  const r = size / 2;
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: color,
        borderTopLeftRadius: r,
        borderTopRightRadius: r,
        borderBottomRightRadius: r,
        transform: [{ rotate: '-45deg' }],
        opacity,
      }}
    />
  );
}

// Telephone handset: a 13px outline with the earpiece corner squared,
// tilted 8deg like the design's call-log card.
export function HandsetGlyph({ color }: { color: string }) {
  return (
    <View
      style={{
        width: 13,
        height: 13,
        borderWidth: 2,
        borderColor: color,
        borderTopLeftRadius: 8,
        borderTopRightRadius: 8,
        borderBottomRightRadius: 8,
        borderBottomLeftRadius: 3,
        transform: [{ rotate: '8deg' }],
      }}
    />
  );
}

// Attach-sheet: photo (frame + sun dot + mountain), 23x19.
export function PhotoGlyph({ color }: { color: string }) {
  return (
    <View style={{ width: 23, height: 19, borderWidth: 2, borderColor: color, borderRadius: 4, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', top: 3, left: 3, width: 5, height: 5, borderRadius: radius.round, backgroundColor: color }} />
      <View
        style={{
          position: 'absolute',
          bottom: -1,
          left: 2,
          width: 0,
          height: 0,
          borderLeftWidth: 7,
          borderRightWidth: 8,
          borderBottomWidth: 9,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderBottomColor: color,
        }}
      />
    </View>
  );
}

// Attach-sheet: camera (body + lens ring + top hump), 24x17.
export function CameraGlyph({ color }: { color: string }) {
  return (
    <View
      style={{
        width: 24,
        height: 17,
        borderWidth: 2,
        borderColor: color,
        borderRadius: 4,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: radius.round, borderWidth: 2, borderColor: color }} />
      <View style={{ position: 'absolute', top: -4, left: 5, width: 8, height: 4, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: color }} />
    </View>
  );
}

// Attach-sheet: document (page outline with three text lines), 17x22.
export function DocGlyph({ color }: { color: string }) {
  return (
    <View
      style={{
        width: 17,
        height: 22,
        borderWidth: 2,
        borderColor: color,
        borderRadius: 3,
        justifyContent: 'center',
        gap: 2.5,
        paddingHorizontal: 3,
      }}
    >
      <View style={{ height: 2, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ height: 2, backgroundColor: color, borderRadius: 1 }} />
      <View style={{ height: 2, width: '60%', backgroundColor: color, borderRadius: 1 }} />
    </View>
  );
}
