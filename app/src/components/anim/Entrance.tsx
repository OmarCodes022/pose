import type { ReactNode } from 'react';
import { Animated, type StyleProp, type ViewStyle } from 'react-native';
import { useEntrance, type EntranceConfig } from './useEntrance';

// Drop-in wrapper for the posé `scrIn` mount entrance. Wrap any block
// (header, card, list row) to fade+rise it in. Stagger a list by passing
// `delay={index * step}`.
export function Entrance({
  children,
  style,
  testID,
  delay,
  duration,
  distance,
  fade,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
} & EntranceConfig) {
  const anim = useEntrance({ delay, duration, distance, fade });
  return (
    <Animated.View testID={testID} style={[style, anim]}>
      {children}
    </Animated.View>
  );
}
