import { useEffect, useState, type ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';

// The posé `pulseGlow` keyframe as an ambient-opacity WRAPPER:
//   0%,100% { opacity:max } 50% { opacity:min }  infinite
// Wraps arbitrary content (status glyphs, the "AI is replying" dot, a row
// of typing dots) in a breathing opacity loop. `PulseDot` is the sibling
// for the self-contained-dot case; this one wraps whatever you give it.
//
// Accepts BOTH `period` and `duration` for the full cycle (different
// screens named it differently); `period` wins if both are passed.

export function usePulse(period = 2000, min = 0.4, delay = 0, max = 1): Animated.Value {
  const [v] = useState(() => new Animated.Value(max));

  useEffect(() => {
    const half = period / 2;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: min, duration: half, delay, useNativeDriver: true }),
        Animated.timing(v, { toValue: max, duration: half, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, period, min, delay, max]);

  return v;
}

export function PulseView({
  period,
  duration,
  min = 0.4,
  max = 1,
  delay = 0,
  style,
  testID,
  children,
}: {
  /** Full cycle in ms. Design range 1200-2000. Alias of `duration`. */
  period?: number;
  /** Full cycle in ms. Alias of `period` (kept for callers that named it this). */
  duration?: number;
  min?: number;
  max?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: ReactNode;
}) {
  const opacity = usePulse(period ?? duration ?? 2000, min, delay, max);
  return (
    <Animated.View testID={testID} style={[style, { opacity }]}>
      {children}
    </Animated.View>
  );
}
