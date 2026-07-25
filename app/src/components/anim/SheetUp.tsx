import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Animated, Easing, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

// The posé `sheetUp` keyframe: bottom sheets / menus sliding up.
//   from { translateY(100%) } to { translateY(0) }  .22s ease
// RN has no percentage transforms, so the sheet measures its own height
// on layout and animates from that offset to 0.
export function SheetUp({
  children,
  duration = 220,
  style,
  testID,
}: {
  children: ReactNode;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [progress] = useState(() => new Animated.Value(0)); // 0 = down/hidden, 1 = up/shown
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (height <= 0) return;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, height, duration]);

  const onLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0 && h !== height) setHeight(h);
  };

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [height || 600, 0] });

  return (
    <Animated.View testID={testID} onLayout={onLayout} style={[style, { transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}
