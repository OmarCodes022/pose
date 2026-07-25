import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { colors, radius } from '../theme';

// The posé floating action button: a 54px sage disc with a soft drop
// shadow, pinned bottom-right of a screen. Generic — callers pass the
// glyph as children and position it via `style`.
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
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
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
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}
