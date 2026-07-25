import { useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';

// The posé `scrIn` keyframe as a reusable hook:
//   from { opacity:0; transform:translateY(distance) } to { opacity:1; translateY(0) }
// Design uses `.3s ease` (with .18s/.2s variants). Returns an animated
// style object to spread onto an Animated.View. Pass `delay` to stagger
// list rows via their index.
export type EntranceConfig = {
  /** Stagger offset in ms (e.g. index * 45 for a list). */
  delay?: number;
  /** Duration in ms. Design default is 300 (scrIn .3s). */
  duration?: number;
  /** translateY travel in px. Design default is 8. */
  distance?: number;
  /** When false, only slide (parent owns the fade so children don't double-ramp opacity). */
  fade?: boolean;
};

export function useEntrance({ delay = 0, duration = 300, distance = 8, fade = true }: EntranceConfig = {}) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [progress, delay, duration]);

  return {
    opacity: fade ? progress : 1,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
    ],
  } as const;
}
