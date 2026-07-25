import { Animated, Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from '../theme';
import { usePressScale } from './anim';

// The posé floating action button: a 54px sage disc with a soft drop
// shadow, pinned bottom-right of a screen. Generic — callers pass the
// glyph as children and position it via `style`. Presses give a springy
// scale/opacity dip (the design's transition:.2s interactive feedback).
export function Fab({
  onPress,
  children,
  accessibilityLabel,
  style,
  testID,
}: {
  onPress: () => void;
  children: React.ReactNode;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const press = usePressScale({ scale: 0.9, opacity: 0.9 });
  return (
    <Pressable
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={style}
    >
      <Animated.View
        style={[
          {
            width: 54,
            height: 54,
            borderRadius: radius.round,
            backgroundColor: colors.sage,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#000',
            shadowOpacity: 0.45,
            shadowRadius: 18,
            shadowOffset: { width: 0, height: 6 },
            elevation: 8,
          },
          press.style,
        ]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}
