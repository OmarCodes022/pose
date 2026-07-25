import { useEffect, useState } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

// The posé `ring` keyframe: an expanding, fading halo behind a live
// status dot.
//   0% { scale(.85); opacity:.5 } 80% { scale(1.5); opacity:0 } 100% { opacity:0 }
// Two call styles:
//   - pass `style` (usually absolute, inset around a dot): a bordered ring.
//   - pass `size`: a self-sized, absolutely-centred FILLED halo (the caller
//     gives the parent the dot's box); `fill` overrides which of the two.
export function Ring({
  color,
  size,
  fill,
  borderWidth = 1.5,
  duration = 2400,
  style,
  testID,
}: {
  color: string;
  /** Self-size (px) + absolutely position; defaults to a filled halo. */
  size?: number;
  /** Force filled (true) or bordered (false); defaults to filled when `size` is set. */
  fill?: boolean;
  borderWidth?: number;
  /** Full cycle in ms. Design range is 2400-2600. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, duration]);

  const scale = progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.85, 1.5, 1.5] });
  const opacity = progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.5, 0, 0] });

  const base: ViewStyle =
    size != null
      ? { position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size / 2 }
      : { borderRadius: 999 };
  const paint: ViewStyle = (fill ?? size != null)
    ? { backgroundColor: color }
    : { borderWidth, borderColor: color };

  return (
    <Animated.View
      pointerEvents="none"
      testID={testID}
      style={[base, paint, style, { opacity, transform: [{ scale }] }]}
    />
  );
}
