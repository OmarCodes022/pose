import { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

// The posé `pulseGlow` keyframe as a reusable dot:
//   0%,100% { opacity:1 } 50% { opacity:min }  infinite
// Used on live/status indicators (WhatsApp-offline dot, typing dots, live
// booking dots). `delay` staggers a row of live dots (design uses .2/.4s).
export function PulseDot({
  size = 8,
  color,
  duration = 1600,
  delay = 0,
  min = 0.4,
  style,
  testID,
}: {
  size?: number;
  color: string;
  /** Full cycle in ms. Design range is 1200-2000. */
  duration?: number;
  /** Phase offset in ms for staggered dot rows. */
  delay?: number;
  /** Trough opacity at 50%. Design default is .4. */
  min?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const half = duration / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: min,
          duration: half,
          delay,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: half,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, duration, delay, min]);

  return (
    <Animated.View
      testID={testID}
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity },
        style,
      ]}
    />
  );
}
