import { View } from 'react-native';
import { colors, radius } from '../theme';

// CSS-drawn inbox glyphs from the posé prototype, as tiny View
// compositions (same approach as Glyphs.tsx). Each has two uses: the row
// trailing marker (the defaults) and the larger swipe-action variant, for
// which callers pass the action panel's exact numbers from the prototype.

// Teardrop pin: border-radius 50% 50% 50% 0, rotated 45deg.
export function PinGlyph({
  size = 11,
  stroke = 1.6,
  color = colors.t3,
  testID,
}: {
  size?: number;
  stroke?: number;
  color?: string;
  testID?: string;
}) {
  const r = size / 2;
  return (
    <View
      testID={testID}
      style={{
        width: size,
        height: size,
        borderWidth: stroke,
        borderColor: color,
        borderTopLeftRadius: r,
        borderTopRightRadius: r,
        borderBottomRightRadius: r,
        transform: [{ rotate: '45deg' }],
      }}
    />
  );
}

// Mute: a circle crossed by a 45deg slash, clipped to the circle.
export function MuteGlyph({
  size = 12,
  stroke = 1.6,
  slashWidth = 15,
  slashTop = 5,
  color = colors.t3,
  testID,
}: {
  size?: number;
  stroke?: number;
  slashWidth?: number;
  slashTop?: number;
  color?: string;
  testID?: string;
}) {
  return (
    <View testID={testID} style={{ width: size, height: size, borderRadius: radius.round, overflow: 'hidden' }}>
      <View style={{ width: size, height: size, borderWidth: stroke, borderColor: color, borderRadius: radius.round }} />
      <View
        style={{
          position: 'absolute',
          top: slashTop,
          left: -1,
          width: slashWidth,
          height: stroke,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

// Mark read/unread: a 14x11 envelope outline with a bar under the top edge.
export function MarkGlyph({ color = colors.sage, testID }: { color?: string; testID?: string }) {
  return (
    <View testID={testID} style={{ width: 14, height: 11, borderWidth: 2, borderColor: color, borderRadius: 3 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 2, height: 2, backgroundColor: color }} />
    </View>
  );
}

// Archive: an open lid above a down-pointing triangle.
export function ArchiveGlyph({ color = colors.clay, testID }: { color?: string; testID?: string }) {
  return (
    <View testID={testID} style={{ alignItems: 'center', gap: 1.5 }}>
      <View
        style={{
          width: 15,
          height: 4,
          borderWidth: 2,
          borderBottomWidth: 0,
          borderColor: color,
          borderTopLeftRadius: 2,
          borderTopRightRadius: 2,
        }}
      />
      <View
        style={{
          width: 0,
          height: 0,
          borderLeftWidth: 4,
          borderRightWidth: 4,
          borderTopWidth: 5,
          borderLeftColor: 'transparent',
          borderRightColor: 'transparent',
          borderTopColor: color,
        }}
      />
    </View>
  );
}
