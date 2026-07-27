import { ScrollView, Text, View } from 'react-native';
import { FadeSlideIn } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import { colors, fonts, radius } from '../theme';

// SMS (isSms): the prototype shows a dedicated SMS line where customers
// text the business and the AI reads & replies, just like WhatsApp. The
// backend has NO SMS channel yet (it needs a phone-number provider), so
// this screen keeps the design's layout - icon, headline, explainer and
// number row - but reflects the real state (not connected) rather than
// fabricating an active number or a live "Active" status.
const L = {
  title: 'SMS',
  headline: 'SMS line',
  status: 'Not connected yet',
  desc: 'Clients text a dedicated number and posé reads & replies, just like WhatsApp.',
  num_label: 'SMS number',
  num_value: 'Not set up',
  note: 'SMS needs a phone-number provider connected to your account. It is not available yet - WhatsApp is your live channel.',
} as const;

export function SmsSettingsScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={L.title} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <FadeSlideIn delay={0} style={{ paddingTop: 26, paddingHorizontal: 18, alignItems: 'center' }}>
          {/* Static icon (no live pulse ring): the line is not connected. */}
          <View style={{ width: 76, height: 76, borderRadius: radius.round, backgroundColor: colors.blueDim, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 31, height: 26, borderWidth: 2.5, borderColor: colors.blue, borderRadius: 8, borderBottomLeftRadius: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }}>
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
              <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.blue }} />
            </View>
          </View>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 24, marginTop: 16, color: colors.tx }}>{L.headline}</Text>
          <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 6, fontFamily: fonts.body }}>{L.status}</Text>
        </FadeSlideIn>

        {/* Explainer (design's blue-dim callout). */}
        <FadeSlideIn delay={70} style={{ marginHorizontal: 18, marginTop: 24, flexDirection: 'row', gap: 11, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xl, backgroundColor: colors.blueDim, borderWidth: 1, borderColor: 'rgba(157,180,208,0.24)' }}>
          <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.blue, marginTop: 4 }} />
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 18.75, fontFamily: fonts.body }}>{L.desc}</Text>
        </FadeSlideIn>

        {/* SMS number row (design layout, honest value while not connected). */}
        <FadeSlideIn delay={110} style={{ marginHorizontal: 18, marginTop: 16, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 15 }}>
            <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{L.num_label}</Text>
            <Text style={{ fontSize: 13.5, color: colors.t3, fontFamily: fonts.mono }}>{L.num_value}</Text>
          </View>
        </FadeSlideIn>

        <FadeSlideIn delay={150}>
          <Text style={{ marginHorizontal: 18, marginTop: 16, fontSize: 12.5, color: colors.t3, lineHeight: 18.75, fontFamily: fonts.body }}>{L.note}</Text>
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}
