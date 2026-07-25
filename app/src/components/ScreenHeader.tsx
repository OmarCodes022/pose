import { useNavigation } from '@react-navigation/native';
import { Pressable, Text, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '../theme';

// The posé sub-screen header: a sage back chevron and a bold title,
// clearing the notch via the top inset. Used by the settings sub-screens
// now that native headers are hidden app-wide.
export function ScreenHeader({ title }: { title: string }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.s0 }}>
      <Pressable onPress={() => navigation.goBack()} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
      </Pressable>
      <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{title}</Text>
    </View>
  );
}
