import { type ReactNode, useState } from 'react';
import {
  Animated,
  Easing,
  type GestureResponderEvent,
  Pressable,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

// Press-feedback wrapper for interactive elements the design marks with
// `transition:.2s`. On press-in the inner box dips its scale + opacity over
// ~0.2s (native driver), springing back on press-out. Keeps the full
// Pressable API (onPress, disabled, testID, hitSlop…) so wiring is intact.
export interface PressScaleProps {
  children: ReactNode;
  onPress?: (e: GestureResponderEvent) => void;
  onPressIn?: (e: GestureResponderEvent) => void;
  onPressOut?: (e: GestureResponderEvent) => void;
  disabled?: boolean;
  testID?: string;
  hitSlop?: number;
  /** Style applied to the animated (visible) box. */
  style?: StyleProp<ViewStyle>;
  /** Style applied to the outer Pressable (layout, e.g. flex:1). */
  containerStyle?: StyleProp<ViewStyle>;
  activeScale?: number;
  activeOpacity?: number;
}

const EASE = Easing.out(Easing.ease);

export function PressScale({
  children,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  testID,
  hitSlop,
  style,
  containerStyle,
  activeScale = 0.96,
  activeOpacity = 0.85,
}: PressScaleProps) {
  // Lazy state init: one Animated.Value per instance, no ref read in render.
  const [v] = useState(() => new Animated.Value(0));

  const drive = (to: number) =>
    Animated.timing(v, { toValue: to, duration: 200, easing: EASE, useNativeDriver: true }).start();

  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, activeScale] });
  const opacity = v.interpolate({ inputRange: [0, 1], outputRange: [1, activeOpacity] });

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      hitSlop={hitSlop}
      onPress={onPress}
      onPressIn={(e) => {
        if (!disabled) drive(1);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        drive(0);
        onPressOut?.(e);
      }}
      style={containerStyle}
    >
      <Animated.View style={[style, { transform: [{ scale }], opacity }]}>{children}</Animated.View>
    </Pressable>
  );
}
