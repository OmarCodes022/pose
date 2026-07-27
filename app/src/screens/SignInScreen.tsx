import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import { cognitoConfig } from '../auth/cognitoConfig';
import { createPasswordAuthClient, PasswordAuthError } from '../auth/passwordAuth';
import { useHostedUiSignIn } from '../auth/useHostedUiSignIn';
import { PressableScale, ScreenIn } from '../components/anim';
import type { AuthStackParamList } from '../navigation/types';
import { colors, em, fonts, radius } from '../theme';
import { GoogleMark } from './LoginScreen';

// Sign in (isSignin), ported 1:1 from the posé prototype: back chevron,
// wordmark, Spectral title + subtitle, email + password fields (Show/Hide
// swaps secureTextEntry), a CTA that looks inert until both fields are
// non-empty, the empty-submit danger card, an "or" divider, the Google
// button and the create-account footer.
//
// Submit runs the real Cognito USER_PASSWORD_AUTH flow (passwordAuth.ts).
// The deployed user-pool client does not enable that flow yet, so Cognito's
// rejection is surfaced in the same danger card - never a faked success.
// The Forgot-password / Create-account stubs are rendered visibly disabled
// with a reason (the SmsSettings "not available yet" honesty pattern),
// since no backend path exists for either.

// Design copy (L.* English).
const L = {
  brand: 'posé',
  title: 'Sign in',
  sub: 'Use the email you signed up with.',
  email: 'Email',
  pw: 'Password',
  pw_ph: 'Your password',
  show: 'Show',
  hide: 'Hide',
  forgot: 'Forgot password?',
  cta: 'Sign in',
  or: 'or',
  err: 'Enter your email and password to continue.',
  new: 'New to posé?',
  create: 'Create an account',
  google: 'Continue with Google',
  // App-only honesty note for the two disabled stubs (no design copy exists).
  stub_note: 'Password reset and in-app account creation are not available yet - use Continue with Google.',
} as const;

// iOS back glyph is ‹, Android ← (prototype backIcon).
const BACK_GLYPH = Platform.OS === 'android' ? '←' : '‹';

const FIELD_LABEL = {
  fontFamily: fonts.bodyBold,
  fontSize: 11,
  letterSpacing: em(11, 0.05),
  textTransform: 'uppercase',
  color: colors.t3,
} as const;

export function SignInScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<AuthStackParamList, 'SignIn'>>();
  const { completeSignIn } = useAuth();
  const { ready, prompt } = useHostedUiSignIn();
  const passwordAuth = useMemo(() => createPasswordAuthClient(cognitoConfig.region, cognitoConfig.clientId), []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  // 'empty' is the prototype's signinErr (danger card + danger email border);
  // a string is a real Cognito failure shown in the same card style.
  const [error, setError] = useState<'empty' | string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isReady = Boolean(email.trim() && password.trim());

  async function handleSubmit() {
    if (!email.trim() || !password.trim()) {
      setError('empty');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await passwordAuth.signIn(email.trim(), password);
      await completeSignIn(result);
    } catch (e) {
      setError(e instanceof PasswordAuthError ? e.userMessage : 'Could not sign in. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <ScreenIn style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 26, paddingHorizontal: 26 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <PressableScale
          onPress={() => navigation.goBack()}
          accessibilityLabel="Back"
          hitSlop={8}
          style={{ alignSelf: 'flex-start', width: 34, height: 34, alignItems: 'center', justifyContent: 'center', paddingBottom: 3 }}
        >
          <Text style={{ fontSize: 27, color: colors.sage, fontFamily: fonts.body }}>{BACK_GLYPH}</Text>
        </PressableScale>

        <View style={{ marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <View style={{ width: 11, height: 11, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 7, shadowOffset: { width: 0, height: 0 } }} />
          <Text style={{ fontFamily: fonts.serifMedium, fontSize: 21, letterSpacing: 0.4, color: colors.tx }}>{L.brand}</Text>
        </View>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 30, lineHeight: 30 * 1.15, marginTop: 22, color: colors.tx }}>{L.title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 13.5 * 1.5, marginTop: 9, color: colors.t3 }}>{L.sub}</Text>

        <View style={{ marginTop: 26, gap: 15 }}>
          <View>
            <Text style={{ ...FIELD_LABEL, marginBottom: 7 }}>{L.email}</Text>
            <TextInput
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                setError(null);
              }}
              placeholder="lea@studiolea.fr"
              placeholderTextColor={colors.t3}
              keyboardType="email-address"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={L.email}
              style={{
                backgroundColor: colors.field,
                borderWidth: 1,
                borderColor: error === 'empty' ? 'rgba(229,143,130,0.5)' : colors.line2,
                borderRadius: radius.input,
                paddingVertical: 13,
                paddingHorizontal: 14,
                fontSize: 14.5,
                fontFamily: fonts.body,
                color: colors.tx,
              }}
            />
          </View>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 7 }}>
              <Text style={FIELD_LABEL}>{L.pw}</Text>
              <PressableScale onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 11.5, color: colors.sage }}>{showPw ? L.hide : L.show}</Text>
              </PressableScale>
            </View>
            <TextInput
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setError(null);
              }}
              placeholder={L.pw_ph}
              placeholderTextColor={colors.t3}
              secureTextEntry={!showPw}
              autoComplete="current-password"
              autoCapitalize="none"
              accessibilityLabel={L.pw}
              style={{
                backgroundColor: colors.field,
                borderWidth: 1,
                borderColor: colors.line2,
                borderRadius: radius.input,
                paddingVertical: 13,
                paddingHorizontal: 14,
                fontSize: 14.5,
                fontFamily: fonts.body,
                color: colors.tx,
                letterSpacing: em(14.5, 0.02),
              }}
            />
          </View>
          {/* Stub: no password-reset backend exists - visibly disabled. */}
          <View accessibilityState={{ disabled: true }} style={{ alignSelf: 'flex-end', opacity: 0.4 }}>
            <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 12.5, color: colors.t2 }}>{L.forgot}</Text>
          </View>
        </View>

        {error !== null && (
          <View style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 11, paddingHorizontal: 13, borderRadius: radius.input, backgroundColor: colors.dangerDim, borderWidth: 1, borderColor: 'rgba(229,143,130,0.3)' }}>
            <View style={{ width: 7, height: 7, borderRadius: radius.round, backgroundColor: colors.danger }} />
            <Text style={{ flex: 1, fontFamily: fonts.bodySemibold, fontSize: 12.5, color: colors.danger, lineHeight: 12.5 * 1.4 }}>
              {error === 'empty' ? L.err : error}
            </Text>
          </View>
        )}

        <View style={{ flex: 1, minHeight: 20 }} />

        <PressableScale
          onPress={() => void handleSubmit()}
          disabled={isSubmitting}
          testID="signin-submit"
          accessibilityLabel={L.cta}
          style={{ paddingVertical: 15, borderRadius: radius.card, backgroundColor: isReady ? colors.sage : colors.s2, alignItems: 'center', justifyContent: 'center' }}
        >
          {isSubmitting ? (
            <ActivityIndicator color={colors.bg} />
          ) : (
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: isReady ? colors.bg : colors.t3 }}>{L.cta}</Text>
          )}
        </PressableScale>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, marginVertical: 15 }}>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
          <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 11.5, color: colors.t3 }}>{L.or}</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        </View>

        <PressableScale
          onPress={prompt}
          disabled={!ready}
          style={{ opacity: ready ? 1 : 0.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 11, paddingVertical: 14, borderRadius: radius.card, backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.line2 }}
        >
          <GoogleMark size={17} />
          <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 14.5, color: colors.tx }}>{L.google}</Text>
        </PressableScale>

        {/* Stub: account creation happens on the Hosted UI - visibly disabled here. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16 }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.t3 }}>{L.new}</Text>
          <View accessibilityState={{ disabled: true }} style={{ opacity: 0.4 }}>
            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 12.5, color: colors.sage }}>{L.create}</Text>
          </View>
        </View>
        <Text style={{ fontFamily: fonts.body, fontSize: 11, color: colors.t3, textAlign: 'center', lineHeight: 11 * 1.5, marginTop: 6 }}>{L.stub_note}</Text>
      </ScrollView>
    </ScreenIn>
  );
}
