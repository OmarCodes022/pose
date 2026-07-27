import { useNavigation } from '@react-navigation/native';
import type { ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale } from './anim';
import { colors, fonts, text } from '../theme';

// The posé sub-screen header (prototype: sticky bar, 8px 12px 10px padding,
// s0 surface, bottom hairline): a 34px sage back chevron - `‹` on iOS,
// `←` on Android per the design's backIcon - and a 17px bold title,
// clearing the notch via the top inset. Native headers are hidden
// app-wide, so every sub-screen draws this one. `right` slots a trailing
// action (e.g. the service editor's Save).
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: insets.top + 8,
        paddingHorizontal: 12,
        paddingBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
        backgroundColor: colors.s0,
      }}
    >
      <PressableScale
        testID="header-back"
        onPress={onBack ?? (() => navigation.goBack())}
        hitSlop={8}
        activeScale={0.86}
        style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 27, color: colors.sage, marginTop: Platform.OS === 'android' ? -1 : -3 }}>
          {Platform.OS === 'android' ? '←' : '‹'}
        </Text>
      </PressableScale>
      <Text style={{ flex: 1, fontSize: text.headerTitle, fontFamily: fonts.bodyBold, color: colors.tx }}>{title}</Text>
      {right}
    </View>
  );
}
