import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View, Platform } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import { ApiError } from '../api/client';
import type { SettingsStackParamList } from '../navigation/types';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, Ring, ScreenIn } from '../components/anim';
import { colors, fonts, radius } from '../theme';

// WhatsApp link/status, matched to the posé design (isWhatsApp screen): its
// own header, then one of three states from the reference screenshots -
// LINKED (✓ badge, number, "Active just now", reply-only card, Re-link
// device, Simulate a disconnection), DISCONNECTED (broken-link badge,
// Reconnect), and SCAN-TO-LINK (QR + "link with a code instead" code with a
// live expiry countdown, Save). All backend behaviour is unchanged from the
// relink rewrite - only the presentation now matches the design.

// The countdown is purely informational - the app NO LONGER relaunches the
// worker when a code expires. The worker owns the code lifecycle: it keeps
// the pairing socket alive for the full window (~9min, its qrTimeout) and
// mints a fresh code itself if that lapses; the 3s /wa-session poll then
// surfaces the new one. Relaunching from the app used to KILL the very
// worker holding the in-flight pairing, which is exactly what made linking
// fail ("Couldn't link device"). 3 minutes gives a provider an unhurried
// window to switch to WhatsApp and type the code before it is shown expired.
export const PAIRING_CODE_TTL_SECONDS = 180;

// How long to wait for a worker to boot and produce a code before
// assuming it is stuck (crashed / never launched) and offering a way
// out. A healthy worker connects and requests a code within ~20s; this
// gives generous headroom so a slow-but-working boot is not cut off,
// while a genuinely dead worker no longer traps the provider on an
// infinite spinner with no escape.
export const CONNECTING_TIMEOUT_SECONDS = 45;

const WA_SESSION_QUERY_KEY = ['wa-session'] as const;

// Serif status titles per session state, matching the design's Spectral
// headings.
const STATUS_TITLE: Record<string, string> = {
  linked: 'Linked',
  connecting: 'Connecting…',
  disconnected: 'Disconnected',
  banned: 'Banned',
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

// A human "last active" line from the server timestamp (the design's
// "Last active 2 h ago"). Kept coarse - minutes / hours / days.
function lastActiveLabel(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return 'Last active just now';
  if (mins < 60) return `Last active ${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Last active ${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `Last active ${days} d ago`;
}

// The screen's own header (native headers are hidden app-wide), padded
// past the notch and drawn like the design: a back chevron and title.
function Header({ insets }: { insets: EdgeInsets }) {
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'WhatsAppStatus'>>();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <PressableScale onPress={() => navigation.goBack()} hitSlop={8} style={styles.backButton}>
        <Text style={styles.backIcon}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
      </PressableScale>
      <Text style={styles.headerTitle}>WhatsApp</Text>
    </View>
  );
}

// Sage-filled primary action (Reconnect / Link).
function SolidButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} style={[styles.btnSolid, disabled && styles.btnDisabled]}>
      <Text style={styles.btnSolidText}>{title}</Text>
    </PressableScale>
  );
}

// Outlined secondary action (Re-link device).
function OutlineButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} style={[styles.btnOutline, disabled && styles.btnDisabled]}>
      <Text style={styles.btnOutlineText}>{title}</Text>
    </PressableScale>
  );
}

// The "link with a code instead" card from the scan view: a pairing code
// with a live expiry countdown anchored to the server's mint time (keyed on
// the code by the parent, so a new code remounts and re-anchors). On expiry
// it does NOT relaunch anything - the worker mints its own next code and the
// /wa-session poll swaps it in.
function PairingCard({
  code,
  createdAt,
}: {
  code: string;
  // When the server minted this code. The countdown is derived from this
  // so a code that is already old when the screen opens shows its real
  // remaining time (or expired), instead of a fresh-looking full TTL.
  createdAt: string | null;
}) {
  // Fallback anchor for the rare case the server did not send a timestamp;
  // captured once at mount (the view is keyed on the code, so a new code
  // remounts and re-anchors). Held in lazy state, not a ref read in render.
  const [fallbackAnchor] = useState(() => Date.now());
  const computeSecondsLeft = useCallback(() => {
    const anchorMs = createdAt ? new Date(createdAt).getTime() : fallbackAnchor;
    return Math.max(0, PAIRING_CODE_TTL_SECONDS - Math.floor((Date.now() - anchorMs) / 1000));
  }, [createdAt, fallbackAnchor]);

  // Initial value comes from the lazy initializer (and the code-keyed remount
  // re-anchors it), so the effect only needs to drive the 1s tick.
  const [secondsLeft, setSecondsLeft] = useState(computeSecondsLeft);

  useEffect(() => {
    const interval = setInterval(() => setSecondsLeft(computeSecondsLeft()), 1000);
    return () => clearInterval(interval);
  }, [computeSecondsLeft]);

  const expired = secondsLeft <= 0;

  return (
    <ScreenIn style={styles.codeCard} delay={90} distance={10}>
      <Text style={styles.codeLabel}>Link with a code instead</Text>
      <Text style={[styles.pairingCode, expired && styles.pairingCodeExpired]}>{code}</Text>
      {!expired ? (
        <Text style={styles.countdown}>Expires in {secondsLeft}s</Text>
      ) : (
        <View style={styles.codeRefreshing}>
          <ActivityIndicator color={colors.sage} />
          <Text style={styles.codeRefreshingText}>Code expired - getting a new one...</Text>
        </View>
      )}
    </ScreenIn>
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
        <Text style={styles.waitingText}>Waiting for a code...</Text>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <Text style={styles.waitingText}>This is taking longer than expected.</Text>
      <SolidButton title="Start over" onPress={onStartOver} disabled={isLinking} />
    </View>
  );
}

// CSS-drawn status badges from the design, ported as nested Views.
function LinkedBadge() {
  // The design draws an expanding, fading sage ring behind the linked
  // check (animation:ring 2.6s) instead of a static border.
  return (
    <View style={[styles.iconRing, { backgroundColor: colors.sageDim }]}>
      <Ring color={colors.sage} borderWidth={2} duration={2600} />
      <Text style={styles.checkMark}>✓</Text>
    </View>
  );
}

function BrokenBadge() {
  return (
    <View style={[styles.iconRing, { backgroundColor: 'rgba(229,143,130,0.13)' }]}>
      <View style={styles.brokenLink}>
        <View style={styles.brokenLinkBar} />
      </View>
    </View>
  );
}

function ChatBadge() {
  return (
    <View style={[styles.iconRing, { backgroundColor: colors.sageDim }]}>
      <View style={styles.chatBubble} />
    </View>
  );
}

export function WhatsAppStatusScreen() {
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'WhatsAppStatus'>>();
  const queryClient = useQueryClient();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // The design's "Simulate a disconnection" link is a local, demo-only
  // override (the prototype flips its own state; there is no backend
  // disconnect endpoint). It lets QA preview the disconnected view from a
  // linked session; a real status change from the poll always wins.
  const [simulateDisconnect, setSimulateDisconnect] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: WA_SESSION_QUERY_KEY,
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.status === 'connecting' ? 3000 : false),
  });

  // Remember the number the worker was launched with. On a refresh - or a
  // screen reopen that lost local state - re-mint for the SAME number
  // rather than silently falling back to QR (the "refresh does nothing
  // useful" half of the bug). Only prefill an empty field so it never
  // fights the provider's own typing. Adopted during render when the
  // server value changes (the React "adjust state on prop change"
  // pattern) instead of a setState-in-effect.
  const rememberedNumber = data?.phone_number ?? null;
  const [prevRemembered, setPrevRemembered] = useState<string | null>(null);
  if (rememberedNumber !== prevRemembered) {
    setPrevRemembered(rememberedNumber);
    if (rememberedNumber && phoneNumber.length === 0) setPhoneNumber(rememberedNumber);
  }

  const handleLink = useCallback(async () => {
    setIsLinking(true);
    setLinkError(null);
    setSimulateDisconnect(false);
    try {
      await requestWaSessionLink(client, phoneNumber.trim() || undefined);
      await queryClient.invalidateQueries({ queryKey: WA_SESSION_QUERY_KEY });
    } catch (error) {
      setLinkError(friendlyLinkError(error));
    } finally {
      setIsLinking(false);
    }
  }, [client, queryClient, phoneNumber]);

  // The design's hero top padding differs per view: 26px for the status
  // heroes (waNotLink / waDiscView), 22px for the scan-to-link view.
  const frame = (children: ReactNode, topPad = 26) => (
    <View style={styles.screen}>
      <Header insets={insets} />
      <ScrollView
        contentContainerStyle={[styles.body, { paddingTop: topPad }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenIn>{children}</ScreenIn>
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

  // SCAN-TO-LINK (design waLink): the session is connecting. Show whichever
  // surface the worker produced - a QR to scan and/or a pairing code to type,
  // exactly as the reference lays them out - with a live countdown on the
  // code. If neither is ready yet, a spinner with a stuck-worker escape.
  if (data.status === 'connecting') {
    const hasSurface = Boolean(data.qr_code || data.pairing_code);
    return frame(
      <View style={styles.hero}>
        <Text style={styles.scanTitle}>Scan to link</Text>
        <Text style={styles.breadcrumb}>WhatsApp → Linked devices → Link a device</Text>
        {data.qr_code ? (
          <View style={styles.qrCard}>
            <QRCode value={data.qr_code} size={164} />
          </View>
        ) : null}
        {data.pairing_code ? (
          // Keyed on the code so a genuinely new code remounts and re-anchors
          // its countdown to the server's mint time.
          <PairingCard key={data.pairing_code} code={data.pairing_code} createdAt={data.pairing_code_created_at} />
        ) : null}
        {!hasSurface ? <ConnectingView isLinking={isLinking} onStartOver={() => void handleLink()} /> : null}
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
        <PressableScale onPress={() => navigation.goBack()} style={styles.saveBtn} hitSlop={8}>
          <Text style={styles.saveText}>Save</Text>
        </PressableScale>
      </View>,
      22,
    );
  }

  const disconnected = data.status === 'disconnected' || data.status === 'banned' || simulateDisconnect;

  // DISCONNECTED (design waDiscView): broken-link badge, the last-active
  // line, a plain-language explainer, and a solid Reconnect button.
  if (disconnected) {
    const title = simulateDisconnect ? 'Disconnected' : (STATUS_TITLE[data.status ?? 'disconnected'] ?? 'Disconnected');
    const active = lastActiveLabel(data.last_seen_at);
    return frame(
      <>
        <View style={styles.hero}>
          <BrokenBadge />
          <Text style={styles.statusTitle}>{title}</Text>
          {data.phone_number && <Text style={[styles.phone, styles.phoneMuted]}>{data.phone_number}</Text>}
          {active && <Text style={styles.metaLine}>{active}</Text>}
          <Text style={styles.discSub}>posé lost the link to your WhatsApp, so your AI is offline. Reconnect to bring it back.</Text>
        </View>
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
        <View style={styles.reconnectWrap}>
          <SolidButton title="Reconnect" onPress={() => void handleLink()} disabled={isLinking} />
        </View>
      </>,
    );
  }

  // LINKED (design waNotLink): ✓ badge, number, "Active just now", the
  // reply-only reassurance card, Re-link device, and the demo-only
  // "Simulate a disconnection" link.
  if (data.status === 'linked') {
    return frame(
      <>
        <View style={styles.hero}>
          <LinkedBadge />
          <Text style={styles.statusTitle}>Linked</Text>
          {data.phone_number && <Text style={styles.phone}>{data.phone_number}</Text>}
          <Text style={styles.metaLine}>Active just now</Text>
        </View>

        <View style={styles.replyCard}>
          <View style={styles.replyDot} />
          <Text style={styles.replyText}>
            posé only ever replies to inbound messages - the safest way to run an AI on your number.
          </Text>
        </View>

        {linkError && <Text style={styles.errorText}>{linkError}</Text>}

        <View style={styles.relinkWrap}>
          <OutlineButton title="Re-link device" onPress={() => void handleLink()} disabled={isLinking} />
        </View>
        <PressableScale onPress={() => setSimulateDisconnect(true)} style={styles.simWrap} hitSlop={8}>
          <Text style={styles.simText}>Simulate a disconnection</Text>
        </PressableScale>
      </>,
    );
  }

  // NOT LINKED YET (no design reference - onboarding normally does the first
  // link; this is the fallback when a provider opens WhatsApp settings before
  // ever linking). A number field is kept here only, since the pairing-code
  // flow needs one and there is nowhere else to enter it.
  return frame(
    <>
      <View style={styles.hero}>
        <ChatBadge />
        <Text style={styles.statusTitle}>Not linked yet</Text>
        <Text style={styles.discSub}>Link your WhatsApp so the assistant can receive and reply to messages.</Text>
      </View>
      <View style={styles.linkCard}>
        <Text style={styles.heroSub}>
          Enter your WhatsApp number to link with a code, or leave blank to scan a QR code on the next screen.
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
        <SolidButton title="Link WhatsApp" onPress={() => void handleLink()} disabled={isLinking} />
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
    fontSize: 27,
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
  // Status hero (linked / disconnected / not-linked).
  statusTitle: {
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
  phoneMuted: {
    color: colors.t2,
  },
  metaLine: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t3,
    textAlign: 'center',
    marginTop: 3,
  },
  discSub: {
    fontFamily: fonts.body,
    fontSize: 13,
    color: colors.t2,
    textAlign: 'center',
    lineHeight: 13 * 1.5,
    maxWidth: 290,
    marginTop: 18,
  },
  // Status badges (CSS-drawn in the design).
  iconRing: {
    width: 76,
    height: 76,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: {
    color: colors.sage,
    fontSize: 32,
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
    paddingVertical: 14,
    paddingHorizontal: 15,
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
  relinkWrap: {
    marginTop: 20,
  },
  reconnectWrap: {
    marginTop: 22,
  },
  simWrap: {
    marginTop: 12,
    alignItems: 'center',
    paddingVertical: 6,
  },
  simText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12.5,
    color: colors.t3,
  },
  // Not-linked fallback card (off-design, keeps a number field).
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
  // Scan-to-link.
  scanTitle: {
    fontFamily: fonts.serifMedium,
    fontSize: 23,
    color: colors.tx,
    textAlign: 'center',
  },
  breadcrumb: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t3,
    textAlign: 'center',
    marginTop: 5,
    maxWidth: 270,
    lineHeight: 12.5 * 1.45,
  },
  qrCard: {
    width: 194,
    height: 194,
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
    paddingVertical: 15,
    paddingHorizontal: 15,
    borderRadius: radius.xl,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
  },
  codeLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    letterSpacing: 0.66,
    textTransform: 'uppercase',
    color: colors.t3,
  },
  pairingCode: {
    fontFamily: fonts.mono,
    fontSize: 30,
    letterSpacing: 4.2,
    color: colors.tx,
    marginTop: 9,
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
    marginTop: 8,
  },
  codeRefreshing: {
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  codeRefreshingText: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t3,
    textAlign: 'center',
  },
  waitingText: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    color: colors.t3,
    textAlign: 'center',
  },
  saveBtn: {
    marginTop: 18,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  saveText: {
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    color: colors.sage,
  },
  errorText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    color: colors.danger,
    textAlign: 'center',
    marginTop: 12,
  },
  // Buttons.
  btnSolid: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: 13,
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
    borderRadius: 13,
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
