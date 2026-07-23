import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { ApiError } from '../api/client';
import type { SettingsStackParamList } from '../navigation/types';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { colors, fonts, radius } from '../theme';

// WhatsApp link/status, ported from the posé prototype (isWhatsApp
// screen): its own header, a status hero (linked check / disconnected
// broken-link / not-linked), the reply-only reassurance card, and the
// scan/pairing-code link flow. All backend behaviour is unchanged from
// the relink rewrite - only the presentation now matches the design.

// WhatsApp pairing codes are short-lived. We refresh a bit under
// Baileys' own ~2.5min registration timeout so the app mints a fresh
// code (relaunching the worker cleanly, since the API stops the old
// one) before the worker gives up - rather than leaving a dead code on
// screen, which is exactly what made linking fail ("Couldn't link
// device") when a provider took too long to type it.
export const PAIRING_CODE_TTL_SECONDS = 110;
// Cap unattended auto-refreshes so a provider who walks away from the
// screen does not spawn a fresh Fargate worker every ~2 min forever;
// after this they get an explicit "get a new code" tap instead.
export const MAX_AUTO_REFRESHES = 3;

// How long to wait for a worker to boot and produce a code before
// assuming it is stuck (crashed / never launched) and offering a way
// out. A healthy worker connects and requests a code within ~20s; this
// gives generous headroom so a slow-but-working boot is not cut off,
// while a genuinely dead worker no longer traps the provider on an
// infinite spinner with no escape.
export const CONNECTING_TIMEOUT_SECONDS = 45;

const WA_SESSION_QUERY_KEY = ['wa-session'] as const;

// SPEC.md section 10.5 + section 15 Phase 4 (revisited): real session
// status, and a real link/re-link flow - launches a per-tenant worker
// (POST /wa-session/link) and shows whichever code it generates.
// Entering a phone number switches to WhatsApp's "link with phone
// number" flow (a typed pairing code) instead of a QR - QR linking
// needs a second screen to display the code while the phone's
// WhatsApp scans it, which does not work when the provider only has
// the one phone the app itself is running on. Polls while connecting
// so the screen catches the moment a scan/entry completes even
// without a live WebSocket update; qr_code_ready/pairing_code_ready
// (liveEvents.ts) cover the same transition instantly when the socket
// is connected.
const STATUS_LABEL: Record<string, string> = {
  linked: 'Linked',
  connecting: 'Connecting...',
  disconnected: 'Disconnected',
  banned: 'Banned',
};

// A plain-language line under the status so the provider knows what the
// state means and what to do about it, rather than a bare label.
const STATUS_HELP: Record<string, string> = {
  linked: 'Your WhatsApp is connected and receiving messages.',
  disconnected: 'Your WhatsApp session is not connected. Re-link to start receiving messages again.',
  banned: 'WhatsApp unlinked this device. Tap Re-link and enter a fresh code to reconnect.',
};

// Turns a thrown link error into something a provider can act on. Our
// API returns human-readable messages for the cases they will actually
// hit (invalid number, a link already in progress, a launch failure),
// so those are shown verbatim; auth and network failures get their own
// clear guidance.
export function friendlyLinkError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return 'Your session expired. Sign out and back in, then try again.';
    }
    return error.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}

// The screen's own header (native headers are hidden app-wide), padded
// past the notch and drawn like the design: a back chevron and title.
function Header({ insets }: { insets: EdgeInsets }) {
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'WhatsAppStatus'>>();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <Pressable onPress={() => navigation.goBack()} hitSlop={8} style={styles.backButton}>
        <Text style={styles.backIcon}>‹</Text>
      </Pressable>
      <Text style={styles.headerTitle}>WhatsApp</Text>
    </View>
  );
}

// Primary sage-filled or outlined action, matching the design's two
// button treatments.
function ActionButton({ title, onPress, disabled, variant = 'solid' }: { title: string; onPress: () => void; disabled?: boolean; variant?: 'solid' | 'outline' }) {
  const solid = variant === 'solid';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[solid ? styles.btnSolid : styles.btnOutline, disabled && styles.btnDisabled]}
    >
      <Text style={solid ? styles.btnSolidText : styles.btnOutlineText}>{title}</Text>
    </Pressable>
  );
}

// Shows a pairing code with a live expiry countdown. Mounted fresh
// (via a `key` on the code) per code, so its countdown always starts
// from the full TTL and needs no reset effect. On expiry it calls
// onExpire once - the parent decides whether that auto-mints a new code
// or, once the auto-refresh cap is hit, leaves a manual "Get a new
// code" button.
function PairingCodeView({
  code,
  createdAt,
  autoRefreshExhausted,
  isLinking,
  onExpire,
  onManualRefresh,
}: {
  code: string;
  // When the server minted this code. The countdown is derived from this
  // so a code that is already old when the screen opens shows its real
  // remaining time (or expired), instead of a fresh-looking full TTL that
  // reset on every mount - the "same code, timer keeps resetting" bug.
  createdAt: string | null;
  autoRefreshExhausted: boolean;
  isLinking: boolean;
  onExpire: () => void;
  onManualRefresh: () => void;
}) {
  // Fallback anchor for the rare case the server did not send a
  // timestamp; captured once at mount (the view is keyed on the code, so
  // a new code remounts and re-anchors).
  const fallbackAnchor = useRef(Date.now());
  const computeSecondsLeft = useCallback(() => {
    const anchorMs = createdAt ? new Date(createdAt).getTime() : fallbackAnchor.current;
    return Math.max(0, PAIRING_CODE_TTL_SECONDS - Math.floor((Date.now() - anchorMs) / 1000));
  }, [createdAt]);

  const [secondsLeft, setSecondsLeft] = useState(computeSecondsLeft);

  useEffect(() => {
    setSecondsLeft(computeSecondsLeft());
    const interval = setInterval(() => setSecondsLeft(computeSecondsLeft()), 1000);
    return () => clearInterval(interval);
  }, [computeSecondsLeft]);

  const expired = secondsLeft <= 0;

  // Fire onExpire exactly once, the tick it hits zero - unless the cap is
  // already reached, in which case we wait for a manual refresh instead.
  useEffect(() => {
    if (expired && !autoRefreshExhausted) onExpire();
  }, [expired, autoRefreshExhausted, onExpire]);

  return (
    <View style={styles.hero}>
      <Text style={styles.heroTitle}>Enter this code in WhatsApp</Text>
      <Text style={styles.heroSub}>WhatsApp - Linked devices - Link with phone number</Text>
      <View style={styles.codeCard}>
        <Text style={[styles.pairingCode, expired && styles.pairingCodeExpired]}>{code}</Text>
        {!expired ? (
          <Text style={styles.countdown}>Expires in {secondsLeft}s</Text>
        ) : !autoRefreshExhausted || isLinking ? (
          <View style={styles.codeRefreshing}>
            <ActivityIndicator color={colors.sage} />
            <Text style={styles.heroSub}>Code expired - getting a new one...</Text>
          </View>
        ) : (
          <>
            <Text style={styles.errorText}>This code expired.</Text>
            <ActionButton title="Get a new code" onPress={onManualRefresh} disabled={isLinking} />
          </>
        )}
      </View>
    </View>
  );
}

// The gap between tapping link and the worker producing a code. A live
// WebSocket/poll normally flips this to a code within seconds, but if
// the worker crashed or was never launched, status can sit at
// 'connecting' with no code forever - so after a timeout this offers a
// "Start over" escape rather than an infinite spinner the provider
// cannot back out of.
export function ConnectingView({
  isLinking,
  onStartOver,
  timeoutMs = CONNECTING_TIMEOUT_SECONDS * 1000,
}: {
  isLinking: boolean;
  onStartOver: () => void;
  // Injectable so tests can trip the timeout with a real, tiny delay
  // instead of fighting fake timers against concurrent rendering.
  timeoutMs?: number;
}) {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [timeoutMs]);

  if (!timedOut) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.sage} />
        <Text style={styles.heroSub}>Waiting for a code...</Text>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <Text style={styles.heroSub}>This is taking longer than expected.</Text>
      <ActionButton title="Start over" onPress={onStartOver} disabled={isLinking} />
    </View>
  );
}

// The CSS-drawn status icons from the design, ported as nested Views.
function StatusIcon({ status }: { status: string | null }) {
  if (status === 'disconnected' || status === 'banned') {
    return (
      <View style={[styles.iconRing, { backgroundColor: 'rgba(229,143,130,0.13)' }]}>
        <View style={styles.brokenLink}>
          <View style={styles.brokenLinkBar} />
        </View>
      </View>
    );
  }
  if (status === 'linked') {
    return (
      <View style={[styles.iconRing, { backgroundColor: colors.sageDim }]}>
        <View style={styles.iconRingBorder} />
        <Text style={styles.checkMark}>✓</Text>
      </View>
    );
  }
  // Not linked yet: a neutral chat-bubble glyph.
  return (
    <View style={[styles.iconRing, { backgroundColor: colors.sageDim }]}>
      <View style={styles.chatBubble} />
    </View>
  );
}

export function WhatsAppStatusScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: WA_SESSION_QUERY_KEY,
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.status === 'connecting' ? 3000 : false),
  });

  // Remember the number the worker was launched with. On a refresh - or a
  // screen reopen that lost local state - re-mint for the SAME number
  // rather than silently falling back to QR (the "refresh does nothing
  // useful" half of the bug). Only prefill an empty field so it never
  // fights the provider's own typing.
  const rememberedNumber = data?.phone_number;
  useEffect(() => {
    if (rememberedNumber) setPhoneNumber((p) => (p.length === 0 ? rememberedNumber : p));
  }, [rememberedNumber]);

  const handleLink = useCallback(async () => {
    setIsLinking(true);
    setLinkError(null);
    try {
      await requestWaSessionLink(client, phoneNumber.trim() || undefined);
      await queryClient.invalidateQueries({ queryKey: WA_SESSION_QUERY_KEY });
    } catch (error) {
      setLinkError(friendlyLinkError(error));
    } finally {
      setIsLinking(false);
    }
  }, [client, queryClient, phoneNumber]);

  // How many times the on-screen code has auto-refreshed itself on expiry,
  // capped so an abandoned screen does not relaunch a worker forever.
  const [autoRefreshCount, setAutoRefreshCount] = useState(0);
  const onCodeExpired = useCallback(() => {
    setAutoRefreshCount((c) => c + 1);
    void handleLink();
  }, [handleLink]);

  const frame = (children: ReactNode) => (
    <View style={styles.screen}>
      <Header insets={insets} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {children}
      </ScrollView>
    </View>
  );

  if (isLoading) {
    return frame(
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.sage} />
      </View>,
    );
  }

  if (isError || !data) {
    return frame(
      <View style={styles.center}>
        <Text style={styles.heroTitle}>Could not load the WhatsApp session status.</Text>
        <Text style={styles.heroSub}>Check your connection, then pull back and reopen this screen.</Text>
      </View>,
    );
  }

  if (data.status === 'connecting') {
    return frame(
      <>
        {data.pairing_code ? (
          // Keyed on the code so a genuinely new code remounts the view;
          // its countdown is anchored to the server's mint time so a
          // stale code shows its real remaining time, not a fresh TTL.
          <PairingCodeView
            key={data.pairing_code}
            code={data.pairing_code}
            createdAt={data.pairing_code_created_at}
            autoRefreshExhausted={autoRefreshCount >= MAX_AUTO_REFRESHES}
            isLinking={isLinking}
            onExpire={onCodeExpired}
            onManualRefresh={() => void handleLink()}
          />
        ) : data.qr_code ? (
          <View style={styles.hero}>
            <Text style={styles.heroTitle}>Scan this code in WhatsApp</Text>
            <Text style={styles.heroSub}>WhatsApp - Linked devices - Link a device</Text>
            <View style={styles.qrWrap}>
              <QRCode value={data.qr_code} size={190} />
            </View>
          </View>
        ) : (
          <ConnectingView isLinking={isLinking} onStartOver={() => void handleLink()} />
        )}
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
      </>,
    );
  }

  // Re-linking is offered from every non-connecting state, 'linked'
  // included: a session can read 'linked' in the DB while the worker
  // behind it has silently died (the reconnect gap this button is the
  // manual escape hatch for), so gating re-link on a broken-looking
  // status would leave a provider with a dead session and no way to
  // recover from the app. 'connecting' has its own screen above and
  // never reaches here.
  const linked = data.status === 'linked';
  const statusLabel = data.status ? (STATUS_LABEL[data.status] ?? data.status) : 'Not linked yet';
  const statusHelp = data.status ? STATUS_HELP[data.status] : 'Link your WhatsApp so the assistant can receive and reply to messages.';

  return frame(
    <>
      <View style={styles.hero}>
        <StatusIcon status={data.status ?? null} />
        <Text style={styles.statusLabel}>{statusLabel}</Text>
        {data.phone_number && <Text style={styles.phone}>{data.phone_number}</Text>}
        {data.last_seen_at && <Text style={styles.heroSub}>Last seen {new Date(data.last_seen_at).toLocaleString()}</Text>}
        {statusHelp && <Text style={styles.helpLine}>{statusHelp}</Text>}
      </View>

      {linked && (
        <View style={styles.replyCard}>
          <View style={styles.replyDot} />
          <Text style={styles.replyText}>
            posé only ever replies to inbound messages - the safest way to run an AI on your number.
          </Text>
        </View>
      )}

      <View style={styles.linkCard}>
        <Text style={styles.heroSub}>
          Enter your WhatsApp number to link with a code, or leave blank to scan a QR code on another screen.
        </Text>
        <TextInput
          style={styles.phoneInput}
          placeholder="+33600000001"
          placeholderTextColor={colors.t3}
          keyboardType="phone-pad"
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          autoCapitalize="none"
          editable={!isLinking}
        />
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
        {isLinking && <Text style={styles.heroSub}>Starting the link...</Text>}
        <ActionButton
          title={data.status ? 'Re-link WhatsApp' : 'Link WhatsApp'}
          onPress={() => void handleLink()}
          disabled={isLinking}
          variant={linked ? 'outline' : 'solid'}
        />
      </View>
    </>,
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.s0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    backgroundColor: colors.s0,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  backButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    fontSize: 30,
    lineHeight: 34,
    color: colors.sage,
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: fonts.bodyBold,
    color: colors.tx,
  },
  body: {
    paddingHorizontal: 18,
    paddingTop: 26,
    paddingBottom: 32,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 12,
  },
  hero: {
    alignItems: 'center',
  },
  heroTitle: {
    fontFamily: fonts.serifMedium,
    fontSize: 23,
    color: colors.tx,
    textAlign: 'center',
    marginTop: 16,
  },
  heroSub: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t3,
    textAlign: 'center',
    marginTop: 5,
    lineHeight: 12.5 * 1.45,
  },
  statusLabel: {
    fontFamily: fonts.serifMedium,
    fontSize: 24,
    color: colors.tx,
    textAlign: 'center',
    marginTop: 16,
  },
  phone: {
    fontFamily: fonts.mono,
    fontSize: 15,
    letterSpacing: 0.3,
    color: colors.tx,
    marginTop: 6,
    textAlign: 'center',
  },
  helpLine: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.t2,
    textAlign: 'center',
    lineHeight: 13 * 1.5,
    maxWidth: 300,
    marginTop: 12,
  },
  // Status icons (CSS-drawn in the design).
  iconRing: {
    width: 76,
    height: 76,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconRingBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.round,
    borderWidth: 2,
    borderColor: colors.sage,
  },
  checkMark: {
    color: colors.sage,
    fontSize: 34,
    lineHeight: 40,
  },
  brokenLink: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.danger,
    overflow: 'hidden',
  },
  brokenLinkBar: {
    position: 'absolute',
    left: -4,
    top: 13,
    width: 38,
    height: 2,
    backgroundColor: colors.danger,
    transform: [{ rotate: '45deg' }],
  },
  chatBubble: {
    width: 30,
    height: 26,
    borderRadius: 9,
    borderBottomLeftRadius: 2,
    borderWidth: 2,
    borderColor: colors.sage,
  },
  // Reply-only reassurance card.
  replyCard: {
    flexDirection: 'row',
    gap: 11,
    padding: 15,
    borderRadius: radius.xl,
    backgroundColor: colors.sageDim,
    borderWidth: 1,
    borderColor: 'rgba(168,198,160,0.24)',
    marginTop: 24,
  },
  replyDot: {
    width: 9,
    height: 9,
    borderRadius: radius.round,
    backgroundColor: colors.sage,
    marginTop: 4,
  },
  replyText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t2,
    lineHeight: 12.5 * 1.5,
  },
  // Link / re-link card.
  linkCard: {
    marginTop: 22,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
  },
  phoneInput: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.md,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: fonts.mono,
    color: colors.tx,
  },
  // Scan / pairing.
  qrWrap: {
    width: 220,
    height: 220,
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  codeCard: {
    width: '100%',
    marginTop: 22,
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    gap: 10,
  },
  pairingCode: {
    fontFamily: fonts.mono,
    fontSize: 32,
    letterSpacing: 4,
    color: colors.tx,
  },
  pairingCodeExpired: {
    color: colors.t3,
    textDecorationLine: 'line-through',
  },
  countdown: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12,
    color: colors.amber,
    textAlign: 'center',
  },
  codeRefreshing: {
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.danger,
    textAlign: 'center',
  },
  // Buttons.
  btnSolid: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSolidText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14.5,
    color: colors.bg,
  },
  btnOutline: {
    width: '100%',
    paddingVertical: 13,
    borderRadius: radius.lg,
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOutlineText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 14,
    color: colors.tx,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
