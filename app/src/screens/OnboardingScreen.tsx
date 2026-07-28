import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Animated, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../api/client';
import { createTenant } from '../api/onboarding';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { PressableScale, ScreenIn } from '../components/anim';
import type { OnboardingStackParamList } from '../navigation/types';
import { colors, em, fonts, radius } from '../theme';
import { useOnboardingCopy } from './onboarding/copy';
import { StepAddress } from './onboarding/StepAddress';
import { StepAi } from './onboarding/StepAi';
import { StepAvailability } from './onboarding/StepAvailability';
import { StepBasics } from './onboarding/StepBasics';
import { StepConnect } from './onboarding/StepConnect';
import { StepFlow } from './onboarding/StepFlow';
import { StepRules } from './onboarding/StepRules';
import { StepServices } from './onboarding/StepServices';

// Onboarding, matched to the posé design (isOnboarding): the 8-step wizard.
// Header on every step: wordmark, the 150px sage progress bar (width
// (step+1)/8, .25s transition), a de-emphasised skip-all ✕, and the
// STEP n OF 8 label. Footer on every step: primary CTA plus the bordered
// `‹ Back` / `Skip for now` secondary buttons (no Back on step 1).
//
// Step 1 persists the studio to the real tenants row (createTenant) - the
// backend then seeds default hours + flow, which is what makes every later
// step skippable while leaving working defaults. Steps 2/3 preview the
// real services / availability read-only and hand off to the real settings
// screens via Customize (back pops to this same step); steps 5-7 edit
// inline against the real tenant. Step 8 runs the real WhatsApp link flow;
// "Enter posé" (or skipping it) invalidates the tenant query so
// RootNavigator swaps into the app.

// The backend requires a non-empty business name to provision a tenant, so
// skipping step 1 without typing one provisions an editable default
// (L.default_biz_name, in the provider's language - Settings -> profile)
// rather than dead-ending the wizard.

// The design collects no timezone on this step; the backend requires one,
// so it is derived from the device rather than faked. Fallback keeps
// creation working if Intl has no zone (older engines / restricted Jest).
function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
  } catch {
    return 'Europe/Paris';
  }
}

const STEP_COUNT = 8;

// Brand row + 150px animated progress bar + skip-all ✕ (40% opacity,
// deliberately de-emphasised).
function OnbHeader({ step, onSkipAll }: { step: number; onSkipAll: () => void }) {
  const L = useOnboardingCopy();
  // Lazy state (not a ref) holds the Animated.Value - the same pattern as
  // components/anim/useEntrance - so render never reads a ref.
  const [fraction] = useState(() => new Animated.Value((step + 1) / STEP_COUNT));

  useEffect(() => {
    // The design's `transition:.25s` on the fill width.
    const anim = Animated.timing(fraction, { toValue: (step + 1) / STEP_COUNT, duration: 250, useNativeDriver: false });
    anim.start();
    return () => anim.stop();
  }, [fraction, step]);

  const width = fraction.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {/* Static glowing dot: box-shadow 0 0 10px sage in the source. */}
        <View style={{ width: 8, height: 8, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } }} />
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.tx }}>{L.brand}</Text>
      </View>
      <View style={{ flex: 1, maxWidth: 150, marginHorizontal: 14, height: 5, borderRadius: 3, backgroundColor: colors.s3, overflow: 'hidden' }}>
        <Animated.View testID="onboarding-progress-fill" style={{ width, height: '100%', borderRadius: 3, backgroundColor: colors.sage }} />
      </View>
      <PressableScale onPress={onSkipAll} hitSlop={10} accessibilityLabel={L.skip_setup} style={{ opacity: 0.4 }}>
        <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.t3 }}>✕</Text>
      </PressableScale>
    </View>
  );
}

export function OnboardingScreen() {
  const L = useOnboardingCopy();
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList, 'Onboarding'>>();
  const { signOut } = useAuth();

  const [step, setStep] = useState(0);
  // Set once createTenant succeeds (or the account turns out to already be
  // linked); steps 2-8 all read/write real tenant data, so they are only
  // reachable with this true.
  const [tenantReady, setTenantReady] = useState(false);
  const [businessName, setBusinessName] = useState('');
  // Ordered so the first entry is the default language (design semantics).
  const [languages, setLanguages] = useState<string[]>(['fr']);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timezone = useMemo(() => deviceTimezone(), []);

  function toggleLanguage(code: string) {
    setLanguages((current) => {
      const index = current.indexOf(code);
      if (index >= 0) {
        // Never remove the last language - a default must always remain.
        return current.length > 1 ? current.filter((c) => c !== code) : current;
      }
      return [...current, code];
    });
  }

  // Step 1 -> persist the studio, then advance. The tenant query is NOT
  // invalidated yet, so RootNavigator keeps us in the wizard until the end.
  // `viaSkip` provisions the editable default name instead of failing.
  async function submitBasics(viaSkip: boolean) {
    if (tenantReady) {
      setStep(1);
      return;
    }
    setError(null);
    const name = businessName.trim() || (viaSkip ? L.default_biz_name : '');
    if (!name) {
      setError(L.name_required);
      return;
    }

    setIsSubmitting(true);
    try {
      await createTenant(client, {
        business_name: name,
        languages,
        default_language: languages[0],
        timezone,
      });
      setTenantReady(true);
      setStep(1);
    } catch (e) {
      // 409: this account is already linked to a tenant - nothing to
      // create, the wizard just continues over the existing data.
      if (e instanceof ApiError && e.status === 409) {
        setTenantReady(true);
        setStep(1);
      } else {
        setError(L.create_error);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  // Entering the app: the tenant exists, so invalidating the query flips
  // RootNavigator over to the tabs.
  function finishOnboarding() {
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  // Skip-all ✕: before a tenant exists the only honest exit is to sign
  // back out (there is no app to enter without one); afterwards it drops
  // straight into the app, like the design's skip-to-inbox.
  function handleSkipAll() {
    if (!tenantReady) void signOut();
    else finishOnboarding();
  }

  const next = () => setStep((s) => Math.min(s + 1, STEP_COUNT - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));

  return (
    <ScreenIn style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 22, paddingHorizontal: 20 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <OnbHeader step={step} onSkipAll={handleSkipAll} />
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 10.5, letterSpacing: em(10.5, 0.06), textTransform: 'uppercase', color: colors.t3, marginTop: 9 }}>
          {L.step.replace('{n}', String(step + 1))}
        </Text>

        {step === 0 && (
          <StepBasics
            businessName={businessName}
            onChangeBusinessName={setBusinessName}
            languages={languages}
            onToggleLanguage={toggleLanguage}
            error={error}
            busy={isSubmitting}
            onNext={() => void submitBasics(false)}
            onSkip={() => void submitBasics(true)}
          />
        )}
        {step === 1 && <StepServices onNext={next} onBack={back} onSkip={next} onCustomize={() => navigation.navigate('Services')} />}
        {step === 2 && <StepAvailability onNext={next} onBack={back} onSkip={next} onCustomize={() => navigation.navigate('Hours')} />}
        {step === 3 && <StepAddress onNext={next} onBack={back} onSkip={next} />}
        {step === 4 && <StepRules onNext={next} onBack={back} onSkip={next} />}
        {step === 5 && <StepFlow onNext={next} onBack={back} onSkip={next} />}
        {step === 6 && <StepAi onNext={next} onBack={back} onSkip={next} />}
        {step === 7 && <StepConnect onFinish={finishOnboarding} onBack={back} />}
      </ScrollView>
    </ScreenIn>
  );
}
