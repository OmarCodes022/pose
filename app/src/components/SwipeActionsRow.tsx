import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { fonts } from '../theme';

// The posé inbox swipe row. The prototype implements swipe-to-reveal with
// a CSS scroll-snap scroller per row (`scroll-snap-type: x mandatory`; the
// row is `scroll-snap-align: start`, the actions panel `end`). The repo has
// no reanimated / gesture-handler, so this is the same idea in RN core: a
// horizontal ScrollView with exactly two snap offsets - 0 (closed) and the
// actions-panel width (open) - so the row snaps open/closed like a native
// swipeable.
export interface SwipeAction {
  key: string;
  label: string;
  /** Icon + label colour (the design's action accent). */
  color: string;
  /** Panel background (the accent's dim tint). */
  bg: string;
  /** Design widths: 70px (Pin / Mute / Unread), 74px (Archive). */
  width?: number;
  icon?: ReactNode;
  onPress: () => void;
  testID?: string;
}

export function SwipeActionsRow({
  children,
  actions,
  testID,
}: {
  children: ReactNode;
  actions: SwipeAction[];
  testID?: string;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  // The row must span exactly one viewport of the scroller so the actions
  // sit fully off-screen while closed. Measured on layout; the window
  // width is the first-frame estimate (inbox rows span the screen).
  const rowWidth = measured || windowWidth;
  const panelWidth = actions.reduce((sum, action) => sum + (action.width ?? 70), 0);
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      testID={testID}
      onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}
      showsHorizontalScrollIndicator={false}
      snapToOffsets={[0, panelWidth]}
      disableIntervalMomentum
      decelerationRate="fast"
      bounces={false}
      overScrollMode="never"
      nestedScrollEnabled
    >
      <View style={{ width: rowWidth }}>{children}</View>
      <View style={{ flexDirection: 'row' }}>
        {actions.map((action) => (
          <Pressable
            key={action.key}
            testID={action.testID}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={() => {
              // Snap shut first so the row closes like a native swipeable.
              scrollRef.current?.scrollTo({ x: 0, animated: true });
              action.onPress();
            }}
            style={{
              width: action.width ?? 70,
              backgroundColor: action.bg,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
            }}
          >
            {action.icon}
            <Text style={{ fontSize: 10.5, fontFamily: fonts.bodyBold, color: action.color }}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
