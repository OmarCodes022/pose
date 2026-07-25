import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useAuth } from '../auth/AuthContext';
import { cognitoConfig, discovery } from '../auth/cognitoConfig';
import { PressableScale, PulseGlow, Ring, ScreenIn } from '../components/anim';
import { colors, fonts, radius } from '../theme';

// Login, ported 1:1 from the posé prototype (isLogin screen): the posé
// wordmark with its glowing sage dot, a serif welcome headline, and the
// Continue-with-Google / Continue-with-email actions over a terms line.
// The sign-in itself is unchanged - Cognito Hosted UI via expo-auth-
// session PKCE, exchanged and handed to completeSignIn.

// Design copy (L.* English). Em dashes in the source are rendered as
// hyphens per house style.
const L = {
  brand: 'posé',
  welcome: 'Your inbox, quietly handled',
  sub: 'The AI receptionist for independent therapists - on WhatsApp and SMS.',
  google: 'Continue with Google',
  email: 'Continue with email',
  terms: 'By continuing you agree to the Terms & Privacy Policy.',
} as const;

// Required once per app so the browser-based auth session resolves
// back into the app rather than leaving a dangling browser tab.
WebBrowser.maybeCompleteAuthSession();

const redirectUri = AuthSession.makeRedirectUri({ scheme: 'rdv', path: 'redirect' });

// The prototype's multicolour Google glyph, ported to react-native-svg.
function GoogleMark() {
  return (
    <Svg width={19} height={19} viewBox="0 0 48 48">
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
  const insets = useSafeAreaInsets();
  const { completeSignIn } = useAuth();
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: cognitoConfig.clientId,
      scopes: ['openid', 'email', 'profile'],
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
    },
    discovery,
  );

  useEffect(() => {
    if (response?.type !== 'success' || !request) return;

    AuthSession.exchangeCodeAsync(
      {
        clientId: cognitoConfig.clientId,
        code: response.params.code,
        redirectUri,
        extraParams: { code_verifier: request.codeVerifier ?? '' },
      },
      discovery,
    ).then((tokenResponse) => {
      void completeSignIn({
        accessToken: tokenResponse.accessToken,
        idToken: tokenResponse.idToken ?? '',
        refreshToken: tokenResponse.refreshToken ?? '',
        expiresInSeconds: tokenResponse.expiresIn ?? 3600,
      });
    });
  }, [response, request, completeSignIn]);

  const signIn = () => void promptAsync();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 34, paddingBottom: insets.bottom + 26, paddingHorizontal: 26 }}>
      {/* Brand + welcome, vertically centred. scrIn entrance on the hero. */}
      <ScreenIn style={{ flex: 1, justifyContent: 'center', alignItems: 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {/* Brand dot: expanding ring glow behind it, and a slow pulseGlow
              on the dot itself over the design's static sage box-shadow. */}
          <View style={{ width: 13, height: 13, alignItems: 'center', justifyContent: 'center' }}>
            <Ring color={colors.sage} borderWidth={2} duration={2600} />
            <PulseGlow duration={2000} min={0.55}>
              <View style={{ width: 13, height: 13, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } }} />
            </PulseGlow>
          </View>
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 26, letterSpacing: 0.5, color: colors.tx }}>{L.brand}</Text>
        </View>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 33, lineHeight: 33 * 1.14, marginTop: 34, color: colors.tx }}>{L.welcome}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 14.5, lineHeight: 14.5 * 1.5, marginTop: 12, maxWidth: 300, color: colors.t3 }}>{L.sub}</Text>
      </ScreenIn>

      {/* Actions: staggered scrIn entrance + press feedback. */}
      <View style={{ gap: 11 }}>
        <ScreenIn delay={120}>
          <PressableScale
            onPress={signIn}
            disabled={!request}
            style={{ opacity: request ? 1 : 0.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11, paddingVertical: 15, borderRadius: radius.xl, backgroundColor: colors.white }}
          >
            <GoogleMark />
            <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 15, color: '#1f1b16' }}>{L.google}</Text>
          </PressableScale>
        </ScreenIn>
        <ScreenIn delay={200}>
          <PressableScale
            onPress={signIn}
            disabled={!request}
            style={{ opacity: request ? 1 : 0.5, paddingVertical: 15, borderRadius: radius.xl, backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.line2, alignItems: 'center' }}
          >
            <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.tx }}>{L.email}</Text>
          </PressableScale>
        </ScreenIn>
        <Text style={{ fontFamily: fonts.body, fontSize: 11.5, color: colors.t3, textAlign: 'center', lineHeight: 11.5 * 1.5, marginTop: 8, maxWidth: 290, alignSelf: 'center' }}>{L.terms}</Text>
      </View>
    </View>
  );
}
