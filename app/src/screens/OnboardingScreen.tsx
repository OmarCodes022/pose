import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { createTenant } from '../api/onboarding';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { useAuth } from '../auth/AuthContext';
import { PressableScale, PulseGlow, Ring, ScreenIn } from '../components/anim';
import { colors, fonts, radius } from '../theme';
import { PAIRING_CODE_TTL_SECONDS } from './WhatsAppStatusScreen';

// Onboarding, matched to the posé design (isOnboarding): a 2-step wizard
// with a brand row, animated progress dots and a close X. Step 1 collects
// the studio (business name + spoken languages) and persists it to the real
// `tenants` row (createTenant); step 2 hands straight to the WhatsApp link
// flow (QR + pairing code + live expiry) and, on "Enter posé", invalidates
// the tenant query so RootNavigator swaps into the app.

// Design copy (L.* English).
const L = {
  brand: 'posé',
  kicker: 'Welcome to posé',
  title: 'Let’s set up your studio',
  sub: 'A few basics and your AI receptionist is ready. Everything here is editable later.',
  biz_name: 'Business name',
  langs_q: 'Languages your AI speaks',
  langs_help: 'Pick every language you work in - the AI only ever writes in these. You can change this anytime in Settings.',
  default_tag: 'Default',
  continue: 'Continue',
  connect_title: 'Connect WhatsApp',
  connect_sub: 'Link your business number so posé can read and reply.',
  finish: 'Enter posé',
} as const;

// The design's language chips (onbLangChips). The first selected code is
// the default language; the picker never lets the last one be removed, so
// a default is always present (matches the prototype's toggle logic).
const LANGUAGE_OPTIONS: readonly { code: string; label: string }[] = [
  { code: 'fr', label: 'Français' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'pt', label: 'Português' },
  { code: 'it', label: 'Italiano' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ar', label: 'العربية' },
  { code: 'ru', label: 'Русский' },
];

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

function FieldLabel({ children, gap = 7 }: { children: string; gap?: number }) {
  return (
    <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 0.55, textTransform: 'uppercase', color: colors.t3, marginBottom: gap }}>
      {children}
    </Text>
  );
}

const fieldInput = {
  backgroundColor: colors.field,
  borderWidth: 1,
  borderColor: colors.line2,
  borderRadius: 12,
  paddingVertical: 13,
  paddingHorizontal: 14,
  fontSize: 14.5,
  fontFamily: fonts.body,
  color: colors.tx,
} as const;

// A single toggleable language chip. Selected chips glow sage; the first
// selected one also carries the "Default" tag.
function LanguageChip({ label, selected, isDefault, onToggle }: { label: string; selected: boolean; isDefault: boolean; onToggle: () => void }) {
  return (
    <PressableScale
      onPress={onToggle}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: radius.lg,
        borderWidth: 1,
        backgroundColor: selected ? colors.sageDim : colors.s1,
        borderColor: selected ? 'rgba(168,198,160,0.45)' : colors.line2,
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 13.5, color: selected ? colors.sage : colors.t2 }}>{label}</Text>
      {isDefault && (
        <Text style={{ fontFamily: fonts.bodyBold, fontSize: 9, letterSpacing: 0.45, textTransform: 'uppercase', color: colors.bg, backgroundColor: colors.sage, paddingVertical: 2, paddingHorizontal: 6, borderRadius: radius.sm, overflow: 'hidden' }}>
          {L.default_tag}
        </Text>
      )}
    </PressableScale>
  );
}

// The brand row + animated progress dots + close X, shared by both steps.
function OnbHeader({ step, onClose }: { step: 0 | 1; onClose: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {/* Brand dot: expanding ring glow + a slow pulseGlow over the
            design's static sage box-shadow. */}
        <View style={{ width: 8, height: 8, alignItems: 'center', justifyContent: 'center' }}>
          <Ring color={colors.sage} borderWidth={1.5} duration={2600} />
          <PulseGlow duration={2000} min={0.55}>
            <View style={{ width: 8, height: 8, borderRadius: radius.round, backgroundColor: colors.sage, shadowColor: colors.sage, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }} />
          </PulseGlow>
        </View>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 18, color: colors.tx }}>{L.brand}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: step === 0 ? 22 : 8, height: 5, borderRadius: 3, backgroundColor: colors.sage }} />
        <View style={{ width: step >= 1 ? 22 : 8, height: 5, borderRadius: 3, backgroundColor: step >= 1 ? colors.sage : colors.line2 }} />
      </View>
      <PressableScale onPress={onClose} hitSlop={8} style={{ width: 28, alignItems: 'flex-end' }}>
        <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.t3 }}>✕</Text>
      </PressableScale>
    </View>
  );
}

// Step 2: hands off to the real WhatsApp link flow. Launches a per-tenant
// worker on mount and polls the session for whatever it produces - a QR to
// scan and/or a pairing code to type, with a live expiry countdown - exactly
// as the design's onbScan lays them out. "Enter posé" completes onboarding.
function ConnectStep({ onFinish }: { onFinish: () => void }) {
  const client = useApiClient();
  const [launchError, setLaunchError] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['wa-session'],
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.qr_code || query.state.data?.pairing_code ? false : 3000),
  });

  // Launch the worker once as the step appears; the poll above surfaces the
  // code it mints. A launch failure is surfaced but never blocks entry.
  useEffect(() => {
    let alive = true;
    requestWaSessionLink(client).catch(() => {
      if (alive) setLaunchError('Could not start the WhatsApp link. You can connect later from Settings.');
    });
    return () => {
      alive = false;
    };
  }, [client]);

  const secondsLeft = useCodeCountdown(data?.pairing_code ?? null, data?.pairing_code_created_at ?? null);
  const hasSurface = Boolean(data?.qr_code || data?.pairing_code);

  return (
    <>
      <ScreenIn style={{ flex: 1, alignItems: 'center', paddingTop: 22 }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 27, lineHeight: 27 * 1.15, color: colors.tx, textAlign: 'center' }}>{L.connect_title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.t3, textAlign: 'center', marginTop: 8, maxWidth: 280, lineHeight: 13.5 * 1.5 }}>{L.connect_sub}</Text>

        {data?.qr_code ? (
          <View style={{ width: 190, height: 190, backgroundColor: colors.white, borderRadius: 18, padding: 15, alignItems: 'center', justifyContent: 'center', marginTop: 22 }}>
            <QRCode value={data.qr_code} size={160} />
          </View>
        ) : (
          <View style={{ height: 190, marginTop: 22, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.sage} />
            {!hasSurface && <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.t3 }}>Preparing your link...</Text>}
          </View>
        )}

        {data?.pairing_code ? (
          <Text style={{ fontFamily: fonts.mono, fontSize: 15, letterSpacing: 1.5, color: colors.t2, marginTop: 16 }}>{data.pairing_code}</Text>
        ) : null}
        {data?.pairing_code && secondsLeft > 0 ? (
          <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.amber, marginTop: 6 }}>Expires in {secondsLeft}s</Text>
        ) : null}
        {launchError ? (
          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 12.5, color: colors.danger, textAlign: 'center', marginTop: 14, maxWidth: 280 }}>{launchError}</Text>
        ) : null}
      </ScreenIn>

      <ScreenIn delay={120}>
        <PressableScale
          onPress={onFinish}
          style={{ width: '100%', paddingVertical: 15, borderRadius: radius.xl, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.bg }}>{L.finish}</Text>
        </PressableScale>
      </ScreenIn>
    </>
  );
}

// Live expiry countdown for a pairing code, anchored to the server's mint
// time so a code that is already old shows its real remaining time. Returns
// seconds left (0 when there is no code).
function useCodeCountdown(code: string | null, createdAt: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!code) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [code]);
  if (!code) return 0;
  const anchorMs = createdAt ? new Date(createdAt).getTime() : now;
  return Math.max(0, PAIRING_CODE_TTL_SECONDS - Math.floor((now - anchorMs) / 1000));
}

export function OnboardingScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { signOut } = useAuth();
  const [step, setStep] = useState<0 | 1>(0);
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

  // Step 1 -> persist the studio, then advance to the WhatsApp connect step.
  // The tenant query is NOT invalidated yet, so RootNavigator keeps us on
  // onboarding until "Enter posé".
  async function handleContinue() {
    setError(null);
    if (!businessName.trim()) {
      setError('Business name is required.');
      return;
    }
    if (languages.length === 0) {
      setError('At least one language is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTenant(client, {
        business_name: businessName.trim(),
        languages,
        default_language: languages[0],
        timezone,
      });
      setStep(1);
    } catch {
      setError('Could not create your account. Try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  // "Enter posé" (or closing from the connect step) drops into the app: the
  // tenant now exists, so invalidating the query flips RootNavigator over.
  function finishOnboarding() {
    void queryClient.invalidateQueries({ queryKey: ['tenant'] });
  }

  // Close X: before a tenant exists the only real exit is to sign back out;
  // once it exists (step 2), closing just enters the app.
  function handleClose() {
    if (step === 0) void signOut();
    else finishOnboarding();
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: insets.bottom + 22, paddingHorizontal: 20, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <OnbHeader step={step} onClose={handleClose} />

        {step === 0 ? (
          <>
            <ScreenIn style={{ flex: 1, paddingTop: 22 }}>
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 1.54, textTransform: 'uppercase', color: colors.sage }}>{L.kicker}</Text>
              <Text style={{ fontFamily: fonts.serifMedium, fontSize: 28, lineHeight: 28 * 1.12, marginTop: 10, color: colors.tx }}>{L.title}</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 13.5, lineHeight: 13.5 * 1.5, marginTop: 9, color: colors.t3 }}>{L.sub}</Text>

              <View style={{ marginTop: 22, gap: 20 }}>
                <View>
                  <FieldLabel>{L.biz_name}</FieldLabel>
                  <TextInput style={fieldInput} value={businessName} onChangeText={setBusinessName} placeholder="Studio Léa" placeholderTextColor={colors.t3} />
                </View>
                <View>
                  <FieldLabel gap={9}>{L.langs_q}</FieldLabel>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {LANGUAGE_OPTIONS.map((option) => (
                      <LanguageChip
                        key={option.code}
                        label={option.label}
                        selected={languages.includes(option.code)}
                        isDefault={languages[0] === option.code}
                        onToggle={() => toggleLanguage(option.code)}
                      />
                    ))}
                  </View>
                  <Text style={{ fontFamily: fonts.body, fontSize: 12, color: colors.t3, marginTop: 9, lineHeight: 12 * 1.45 }}>{L.langs_help}</Text>
                </View>
              </View>

              {error && <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.danger, marginTop: 14 }}>{error}</Text>}
            </ScreenIn>

            <ScreenIn delay={120}>
              <PressableScale
                onPress={() => void handleContinue()}
                disabled={isSubmitting}
                style={{ width: '100%', marginTop: 20, paddingVertical: 15, borderRadius: radius.xl, backgroundColor: colors.sage, opacity: isSubmitting ? 0.6 : 1, alignItems: 'center', justifyContent: 'center' }}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.bg} />
                ) : (
                  <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.bg }}>{L.continue}</Text>
                )}
              </PressableScale>
            </ScreenIn>
          </>
        ) : (
          <ConnectStep onFinish={finishOnboarding} />
        )}
      </ScrollView>
    </View>
  );
}
