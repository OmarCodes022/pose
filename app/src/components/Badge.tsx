import { Text, View } from 'react-native';
import { colors, fonts } from '../theme';

// The posé count pill: a small rounded capsule holding an unread count
// (or any short label). Defaults to the sage/ink unread badge; callers
// override bg/fg for muted (--s2 / --t2) or other variants.
export function Badge({
  label,
  bg = colors.sage,
  fg = colors.bg,
  testID,
}: {
  label: string | number;
  bg?: string;
  fg?: string;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      style={{
        minWidth: 20,
        height: 20,
        paddingHorizontal: 6,
        borderRadius: 10,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: fg, fontSize: 11.5, fontFamily: fonts.bodyBold }}>{label}</Text>
    </View>
  );
}
