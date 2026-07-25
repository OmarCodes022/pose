import { Pressable, Text, View } from 'react-native';
import { colors, fonts, radius } from '../theme';

// The amber "{n} awaiting your approval" banner from the posé inbox: an
// amber count square, the summary label, and a chevron that flips to a
// check when the Needs-you filter is active. Tapping toggles that filter.
export function ApprovalBanner({
  count,
  label,
  active = false,
  onPress,
  testID,
}: {
  count: number;
  label: string;
  active?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const bg = active ? 'rgba(226,192,138,0.18)' : colors.s1;
  const border = active ? 'rgba(226,192,138,0.4)' : colors.line;
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 11,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: radius.xl,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
      }}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: radius.md,
          backgroundColor: colors.amberDim,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontFamily: fonts.serifSemibold, fontSize: 16, color: colors.amber }}>{count}</Text>
      </View>
      <Text style={{ flex: 1, fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.amber }}>{label}</Text>
      <Text style={{ fontSize: 17, color: colors.amber }}>{active ? '✓' : '›'}</Text>
    </Pressable>
  );
}
