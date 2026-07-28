import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useHostedUiSignIn } from '../auth/useHostedUiSignIn';
import { PressableScale, ScreenIn } from '../components/anim';
import type { AuthStackParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Welcome (isLogin), ported 1:1 from the posé prototype: the posé wordmark
// with its glowing sage dot (static glow - the prototype animates nothing
// here beyond the screen's own scrIn), a serif welcome headline, and the
// Continue-with-Google / Continue-with-email actions over a terms line.
// Google runs the real Cognito Hosted UI flow; email routes to the Sign-in
// credentials screen, exactly like the prototype's goSignin.
//
// Copy comes from the i18n bundles (login_* keys); em dashes in the design
// source are rendered as hyphens per house style.

// The wordmark is hardcoded in the prototype's markup, outside its L
// objects - a brand name, never translated.
export const BRAND = 'posé';

// The prototype's multicolour Google glyph, ported to react-native-svg.
// 19px on Welcome, 17px on Sign-in (per each button's inline svg size).
export function GoogleMark({ size = 19 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.4 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.5 29.5 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z"
      />
      <Path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.5 6.5 29.5 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <Path
        fill="#4CAF50"
        d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 34.9 26.7 36 24 36c-5.3 0-9.7-3.6-11.3-8.4l-6.5 5C9.6 39.6 16.2 44 24 44z"
      />
      <Path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4 5.5l6.3 5.3C41.4 36.3 44 30.6 44 24c0-1.3-.1-2.3-.4-3.5z"
      />
    </Svg>
  );
}

export function LoginScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList, 'Login'>>();
  const { ready, prompt } = useHostedUiSignIn();

  return (
    // scrIn .3s on the screen root, exactly one entrance (prototype root).
    <ScreenIn style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, paddingTop: insets.top + 34, paddingBottom: insets.bottom + 26, paddingHorizontal: 26 }}>
        {/* Brand + welcome, vertically centred. */}
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'flex-start' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {/* Static glowing dot: box-shadow 0 0 16px sage in the source. */}
            <View style={{ width: 13, height: 13, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }} />
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 26, letterSpacing: 0.5, color: colors.tx }}>{BRAND}</Text>
          </View>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 33, lineHeight: 33 * 1.14, marginTop: 34, color: colors.tx }}>{t('login_welcome')}</Text>
          <Text style={{ fontFamily: fonts.body, fontSize: 14.5, lineHeight: 14.5 * 1.5, marginTop: 12, maxWidth: 300, color: colors.t3 }}>{t('login_sub')}</Text>
        </View>

        <View style={{ gap: 11 }}>
          <PressableScale
            onPress={prompt}
            disabled={!ready}
            style={{ opacity: ready ? 1 : 0.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11, paddingVertical: 15, borderRadius: radius.card, backgroundColor: colors.white }}
          >
            <GoogleMark />
            <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 15, color: '#1f1b16' }}>{t('login_google')}</Text>
          </PressableScale>
          <PressableScale
            onPress={() => navigation.navigate('SignIn')}
            style={{ paddingVertical: 15, borderRadius: radius.card, backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.line2, alignItems: 'center' }}
          >
            <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.tx }}>{t('login_email')}</Text>
          </PressableScale>
          <Text style={{ fontFamily: fonts.body, fontSize: 11.5, color: colors.t3, textAlign: 'center', lineHeight: 11.5 * 1.5, marginTop: 8, maxWidth: 290, alignSelf: 'center' }}>{t('login_terms')}</Text>
        </View>
      </View>
    </ScreenIn>
  );
}
