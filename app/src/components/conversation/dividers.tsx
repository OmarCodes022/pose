import { useTranslation } from 'react-i18next';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import '../../i18n';
import { colors, em, fonts } from '../../theme';

// The thread's two separators, ported 1:1 from the prototype.

// A centred day pill between message groups: --s2, 11px/700, .04em.
export function DateDivider({ label }: { label: string }) {
  return (
    <View
      style={{
        alignSelf: 'center',
        backgroundColor: colors.s2,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 9,
        paddingVertical: 4,
        paddingHorizontal: 12,
      }}
    >
      <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: em(11, 0.04), color: colors.t3 }}>{label}</Text>
    </View>
  );
}

// The amber unread marker: two rgba(226,192,138,.3) rules around "N new
// messages", placed before the first unread inbound message. The label is
// the i18next-plural new_msgs key (one/other, plus few/many in Russian);
// `count` drives the plural pick and `n` fills the placeholder. onLayout
// reports its y so the screen can scroll it into view.
export function UnreadDivider({ count, onLayout }: { count: number; onLayout?: (e: LayoutChangeEvent) => void }) {
  const { t } = useTranslation();
  return (
    <View testID="unread-divider" onLayout={onLayout} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginVertical: 2 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(226,192,138,0.3)' }} />
      <Text
        style={{
          fontSize: 10.5,
          fontFamily: fonts.bodyBold,
          letterSpacing: em(10.5, 0.07),
          textTransform: 'uppercase',
          color: colors.amber,
        }}
      >
        {t('new_msgs', { count, n: count })}
      </Text>
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(226,192,138,0.3)' }} />
    </View>
  );
}
