import { ScrollView, Text, View } from 'react-native';
import { FadeSlideIn, PulseRing } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, fonts, radius } from '../theme';

// SMS (isSms): the prototype shows a dedicated SMS line where customers
// text the business and the AI reads & replies, just like WhatsApp. The
// backend has no SMS channel yet (it needs a provider integration), so
// this screen presents the feature honestly as not-yet-connected rather
// than fabricating an active number.
const L = {
  title: 'SMS',
  headline: 'SMS line',
  status: 'Not connected yet',
  desc: 'Clients text a dedicated number and posé reads & replies — just like WhatsApp.',
  note: 'SMS needs a phone-number provider to be connected to your account. It is not available yet — WhatsApp is your live channel.',
} as const;

export function SmsSettingsScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <FadeSlideIn delay={0} style={{ paddingTop: 26, paddingHorizontal: 18, alignItems: 'center' }}>
          <View style={{ width: 76, height: 76, borderRadius: radius.round, backgroundColor: colors.blueDim, alignItems: 'center', justifyContent: 'center' }}>
            <PulseRing color={colors.blue} borderWidth={2} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.round }} />
            <View style={{ width: 31, height: 26, borderWidth: 2.5, borderColor: colors.blue, borderRadius: 8, borderBottomLeftRadius: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
            </View>
          </View>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 24, marginTop: 16, color: colors.tx }}>{L.headline}</Text>
          <Text style={{ fontSize: 13, color: colors.t3, marginTop: 6, fontFamily: fonts.bodySemibold }}>{L.status}</Text>
        </FadeSlideIn>
        <FadeSlideIn delay={70} style={{ marginHorizontal: 18, marginTop: 24, flexDirection: 'row', gap: 11, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xl, backgroundColor: colors.blueDim, borderWidth: 1, borderColor: 'rgba(157,180,208,0.24)' }}>
          <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.blue, marginTop: 4 }} />
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 19, fontFamily: fonts.body }}>{L.desc}</Text>
        </FadeSlideIn>
        <FadeSlideIn delay={130}>
          <Text style={{ marginHorizontal: 18, marginTop: 16, fontSize: 12.5, color: colors.t3, lineHeight: 19, fontFamily: fonts.body }}>{L.note}</Text>
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}
