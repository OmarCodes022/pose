import { useTranslation } from 'react-i18next';
import { ScrollView, Text, View } from 'react-native';
import { FadeSlideIn } from '../components/anim';
import { ScreenHeader } from '../components/ScreenHeader';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// SMS (isSms): the prototype shows a dedicated SMS line where customers
// text the business and the AI reads & replies, just like WhatsApp. The
// backend has NO SMS channel yet (it needs a phone-number provider), so
// this screen keeps the design's layout - icon, headline, explainer and
// number row - but reflects the real state (not connected) rather than
// fabricating an active number or a live "Active" status. Copy comes
// from the i18n resources (design set_sms/sms_num_label plus app_sms_*
// additions for the screen's own wording).

export function SmsSettingsScreen() {
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScreenHeader title={t('set_sms')} />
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
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 24, marginTop: 16, color: colors.tx }}>{t('app_sms_line')}</Text>
          <Text style={{ fontSize: 12.5, color: colors.t3, marginTop: 6, fontFamily: fonts.body }}>{t('app_sms_not_connected_yet')}</Text>
        </FadeSlideIn>

        {/* Explainer (design's blue-dim callout). */}
        <FadeSlideIn delay={70} style={{ marginHorizontal: 18, marginTop: 24, flexDirection: 'row', gap: 11, paddingVertical: 14, paddingHorizontal: 15, borderRadius: radius.xl, backgroundColor: colors.blueDim, borderWidth: 1, borderColor: 'rgba(157,180,208,0.24)' }}>
          <View style={{ width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.blue, marginTop: 4 }} />
          <Text style={{ flex: 1, fontSize: 12.5, color: colors.t2, lineHeight: 18.75, fontFamily: fonts.body }}>{t('app_sms_desc')}</Text>
        </FadeSlideIn>

        {/* SMS number row (design layout, honest value while not connected). */}
        <FadeSlideIn delay={110} style={{ marginHorizontal: 18, marginTop: 16, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, paddingHorizontal: 15 }}>
            <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{t('sms_num_label')}</Text>
            <Text style={{ fontSize: 13.5, color: colors.t3, fontFamily: fonts.mono }}>{t('app_sms_not_set_up')}</Text>
          </View>
        </FadeSlideIn>

        <FadeSlideIn delay={150}>
          <Text style={{ marginHorizontal: 18, marginTop: 16, fontSize: 12.5, color: colors.t3, lineHeight: 18.75, fontFamily: fonts.body }}>{t('app_sms_note')}</Text>
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}
