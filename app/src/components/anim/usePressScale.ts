import { useState } from 'react';
import { Animated, type ViewStyle } from 'react-native';

// The posé `transition:.2s` press feedback for interactive elements.
// Returns onPressIn/onPressOut handlers plus an animated style (scale +
// opacity) to spread onto an Animated.View wrapping the pressable's body.
export function usePressScale({
  scale = 0.96,
  opacity = 0.85,
  duration = 120,
}: {
  scale?: number;
  opacity?: number;
  duration?: number;
} = {}) {
  const [pressed] = useState(() => new Animated.Value(0)); // 0 = rest, 1 = pressed

  const to = (toValue: number) =>
    Animated.timing(pressed, { toValue, duration, useNativeDriver: true }).start();

  const style: Animated.WithAnimatedObject<ViewStyle> = {
    opacity: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, opacity] }),
    transform: [{ scale: pressed.interpolate({ inputRange: [0, 1], outputRange: [1, scale] }) }],
  };

  return {
    onPressIn: () => to(1),
    onPressOut: () => to(0),
    style,
  };
}
