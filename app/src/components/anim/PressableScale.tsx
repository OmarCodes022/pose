import { useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// The posé `transition:.2s` press feedback for interactive elements
// (nav + action buttons, rows, toggles, chips). A drop-in Pressable that
// eases scale + opacity down while held and back on release, preserving the
// full Pressable contract (onPress/testID/disabled/hitSlop) so wiring and
// tests are untouched.
//
// Prop names are the UNION of what the per-screen passes used, so any
// caller keeps compiling:
//   scale target  = scaleTo ?? activeScale ?? 0.97
//   rest opacity   = restOpacity ?? baseOpacity ?? 1   (doubles as a disabled dim)
//   pressed opacity = pressedOpacity ?? activeOpacity ?? 0.7
export function PressableScale({
  children,
  style,
  scaleTo,
  activeScale,
  restOpacity,
  baseOpacity,
  pressedOpacity,
  activeOpacity,
  duration = 200,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: Omit<PressableProps, 'style'> & {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  activeScale?: number;
  restOpacity?: number;
  baseOpacity?: number;
  pressedOpacity?: number;
  activeOpacity?: number;
  duration?: number;
}) {
  const [progress] = useState(() => new Animated.Value(0));

  const scaleTarget = scaleTo ?? activeScale ?? 0.97;
  const restOp = restOpacity ?? baseOpacity ?? 1;
  const pressedOp = pressedOpacity ?? activeOpacity ?? 0.7;

  const animateTo = (toValue: number) =>
    Animated.timing(progress, { toValue, duration, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e: GestureResponderEvent) => {
        if (!disabled) animateTo(1);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        if (!disabled) animateTo(0);
        onPressOut?.(e);
      }}
      style={[
        style,
        {
          opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [restOp, pressedOp] }),
          transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, scaleTarget] }) }],
        },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}
