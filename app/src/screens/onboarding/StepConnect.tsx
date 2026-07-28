import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { fetchWaSessionStatus, requestWaSessionLink } from '../../api/waSession';
import { useApiClient } from '../../api/useApiClient';
import { colors, em, fonts } from '../../theme';
import { PAIRING_CODE_TTL_SECONDS } from '../WhatsAppStatusScreen';
import { useOnboardingCopy } from './copy';
import { BackSkipRow, PrimaryButton } from './shared';

// Step 8 - Connect WhatsApp: the real link flow. A per-tenant worker is
// launched on mount and the session polled for whatever it produces - a QR
// to scan and/or a monospace pairing code with its live expiry countdown -
// laid out exactly as the design's onbScan step. "Enter posé" finishes
// onboarding; "Connect later" (the step's skip) finishes too, and the
// link can be completed any time from Settings -> WhatsApp.

// Live expiry countdown for a pairing code, anchored to the server's mint
// time so a code that is already old shows its real remaining time.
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

export function StepConnect({ onFinish, onBack }: { onFinish: () => void; onBack: () => void }) {
  const L = useOnboardingCopy();
  const client = useApiClient();
  // A flag rather than a message: the copy is resolved at render time so
  // it follows the app language (and the launch effect stays off L).
  const [launchFailed, setLaunchFailed] = useState(false);

  const { data } = useQuery({
    queryKey: ['wa-session'],
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.qr_code || query.state.data?.pairing_code ? false : 3000),
  });

  // Launch the worker once as the step appears; the poll above surfaces
  // the code it mints. A launch failure is surfaced but never blocks entry.
  useEffect(() => {
    let alive = true;
    requestWaSessionLink(client).catch(() => {
      if (alive) setLaunchFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [client]);

  const secondsLeft = useCodeCountdown(data?.pairing_code ?? null, data?.pairing_code_created_at ?? null);
  const hasSurface = Boolean(data?.qr_code || data?.pairing_code);

  return (
    <>
      <View style={{ flex: 1, alignItems: 'center', paddingTop: 22 }}>
        <Text style={{ fontFamily: fonts.serifMedium, fontSize: 27, lineHeight: 27 * 1.15, color: colors.tx, textAlign: 'center' }}>{L.connect_title}</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 13.5, color: colors.t3, textAlign: 'center', marginTop: 8, maxWidth: 280, lineHeight: 13.5 * 1.5 }}>
          {L.connect_sub}
        </Text>

        {data?.qr_code ? (
          <View style={{ width: 190, height: 190, backgroundColor: colors.white, borderRadius: 18, padding: 15, alignItems: 'center', justifyContent: 'center', marginTop: 22 }}>
            <QRCode value={data.qr_code} size={160} />
          </View>
        ) : (
          <View style={{ height: 190, marginTop: 22, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.sage} />
            {!hasSurface && <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: colors.t3 }}>{L.wa_preparing}</Text>}
          </View>
        )}

        {data?.pairing_code ? (
          <Text style={{ fontFamily: fonts.mono, fontSize: 15, letterSpacing: em(15, 0.1), color: colors.t2, marginTop: 16 }}>{data.pairing_code}</Text>
        ) : null}
        {data?.pairing_code && secondsLeft > 0 ? (
          <Text style={{ fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.amber, marginTop: 6 }}>
            {L.wa_expires.replace('{n}', String(secondsLeft))}
          </Text>
        ) : null}
        {launchFailed ? (
          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 12.5, color: colors.danger, textAlign: 'center', marginTop: 14, maxWidth: 280 }}>{L.wa_launch_error}</Text>
        ) : null}
      </View>

      <PrimaryButton label={L.finish} onPress={onFinish} />
      <BackSkipRow onBack={onBack} onSkip={onFinish} skipLabel={L.skip_wa} />
    </>
  );
}
