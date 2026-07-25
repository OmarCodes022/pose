import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

// The posé `blink` keyframe (typing/cursor):
//   0%,100% { opacity:.2 } 50% { opacity:1 }  infinite
// Wraps any content in a looping fade.
export function Blink({
  children,
  duration = 1000,
  min = 0.2,
  style,
  testID,
}: {
  children: ReactNode;
  duration?: number;
  min?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [opacity] = useState(() => new Animated.Value(min));

  useEffect(() => {
    const half = duration / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: half, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: min, duration: half, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, duration, min]);

  return (
    <Animated.View testID={testID} style={[style, { opacity }]}>
      {children}
    </Animated.View>
  );
}
