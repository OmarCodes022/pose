import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View, Platform } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';
import { ApiError } from '../api/client';
import type { SettingsStackParamList } from '../navigation/types';
import { fetchWaSessionStatus, requestWaSessionLink, unlinkWaSession } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, Ring, ScreenIn } from '../components/anim';
import '../i18n';
import { colors, fonts, radius } from '../theme';

// WhatsApp link/status, matched to the posé design (isWhatsApp screen): its
// own header, then one of several states - LINKED (✓ badge, number, "Active
// just now", reply-only card, an editable Re-link field, Disconnect),
// DISCONNECTED (broken-link badge, an editable number field + Reconnect),
// and LINK-WITH-A-CODE (the typed pairing code with a live expiry countdown,
// the number it is for, and Cancel). Linking is always the typed
// pairing-code flow (a number is always passed) - the QR path is dead here,
// since scanning needs a second phone to display the code. Copy comes from
// the i18n resources (design wa_* keys plus app_wa_* additions).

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

// Poll fast while a link attempt is in flight (a pairing code can appear at
// any moment) and keep a SLOW heartbeat in every other state. The old
// behaviour - stop polling entirely outside 'connecting' - meant one stale
// or transient 'disconnected' snapshot froze the screen on a dead state
// forever: the code the worker minted seconds later was never fetched, and
// a session that dropped while the Linked view was open never updated
// either. The screen is only mounted while the provider is looking at it,
// so the idle heartbeat costs nothing meaningful.
export const CONNECTING_POLL_MS = 3000;
export const IDLE_POLL_MS = 15000;
export function waSessionPollInterval(status: string | null | undefined): number {
  return status === 'connecting' ? CONNECTING_POLL_MS : IDLE_POLL_MS;
}

// Session status -> its i18n title key, matching the design's Spectral
// headings (wa_linked / wa_connecting / wa_disconnected / wa_banned).
const STATUS_TITLE_KEY: Record<string, string> = {
  linked: 'wa_linked',
  connecting: 'wa_connecting',
  disconnected: 'wa_disconnected',
  banned: 'wa_banned',
};

// Turns a thrown link error into something a provider can act on. Our
// API returns human-readable messages for the cases they will actually
// hit (invalid number, a link already in progress, a launch failure),
// so those are shown verbatim; auth and network failures get their own
// clear guidance.
export function friendlyLinkError(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return t('app_err_session_expired');
    }
    return error.message;
  }
  return t('app_err_network');
}

// A human "last active" line from the server timestamp (the design's
// "Last active 2 h ago"). Kept coarse - minutes / hours / days.
function lastActiveLabel(iso: string | null, t: TFunction): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return t('app_wa_last_now');
  if (mins < 60) return t('app_wa_last_min', { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('app_wa_last_hour', { n: hours });
  const days = Math.floor(hours / 24);
  return t('app_wa_last_day', { n: days });
}

// The screen's own header (native headers are hidden app-wide), padded
// past the notch and drawn like the design: a back chevron and title.
function Header({ insets }: { insets: EdgeInsets }) {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<SettingsStackParamList, 'WhatsAppStatus'>>();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <PressableScale onPress={() => navigation.goBack()} hitSlop={8} style={styles.backButton}>
        <Text style={styles.backIcon}>{Platform.OS === 'android' ? '←' : '‹'}</Text>
      </PressableScale>
      <Text style={styles.headerTitle}>{t('set_wa')}</Text>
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

// Subtle danger text action (Disconnect / Cancel) - both tear the session
// down via unlinkWaSession, so they share one understated treatment.
function DangerButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} style={[styles.btnDanger, disabled && styles.btnDisabled]}>
      <Text style={styles.btnDangerText}>{title}</Text>
    </PressableScale>
  );
}

// Editable phone-number field for the re-link and reconnect flows, prefilled
// with the current number so a provider can CHANGE it before linking - the
// old flows silently reused the remembered number with no way to edit it.
function NumberField({
  value,
  onChangeText,
  editable,
}: {
  value: string;
  onChangeText: (next: string) => void;
  editable: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.numberField}>
      <Text style={styles.numberLabel}>{t('wa_number_label')}</Text>
      <TextInput
        style={styles.phoneInput}
        placeholder="+33600000001"
        placeholderTextColor={colors.t3}
        keyboardType="phone-pad"
        value={value}
        onChangeText={onChangeText}
        autoCapitalize="none"
        editable={editable}
      />
    </View>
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
  const { t } = useTranslation();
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
      <Text style={styles.codeLabel}>{t('wa_switch_code')}</Text>
      <Text style={[styles.pairingCode, expired && styles.pairingCodeExpired]}>{code}</Text>
      {!expired ? (
        <Text style={styles.countdown}>{t('wa_expires', { n: secondsLeft })}</Text>
      ) : (
        <View style={styles.codeRefreshing}>
          <ActivityIndicator color={colors.sage} />
          <Text style={styles.codeRefreshingText}>{t('app_wa_code_expired')}</Text>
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
  const { t } = useTranslation();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [timeoutMs]);

  if (!timedOut) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.sage} />
        <Text style={styles.waitingText}>{t('app_wa_waiting_code')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <Text style={styles.waitingText}>{t('app_wa_taking_long')}</Text>
      <SolidButton title={t('app_wa_start_over')} onPress={onStartOver} disabled={isLinking} />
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
  const { t } = useTranslation();
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Reveals the editable number field on the linked view so the provider can
  // change the number before re-linking (rather than silently reusing it).
  const [relinking, setRelinking] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: WA_SESSION_QUERY_KEY,
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => waSessionPollInterval(query.state.data?.status),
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
    try {
      await requestWaSessionLink(client, phoneNumber.trim() || undefined);
      setRelinking(false);
      await queryClient.invalidateQueries({ queryKey: WA_SESSION_QUERY_KEY });
    } catch (error) {
      setLinkError(friendlyLinkError(error, t));
    } finally {
      setIsLinking(false);
    }
  }, [client, queryClient, phoneNumber, t]);

  // Disconnect (linked) and Cancel (in-flight pairing) both tear the session
  // down and refetch, so the screen leaves 'linked'/'connecting'.
  const handleUnlink = useCallback(async () => {
    setIsLinking(true);
    setLinkError(null);
    try {
      await unlinkWaSession(client);
      setRelinking(false);
      await queryClient.invalidateQueries({ queryKey: WA_SESSION_QUERY_KEY });
    } catch (error) {
      setLinkError(friendlyLinkError(error, t));
    } finally {
      setIsLinking(false);
    }
  }, [client, queryClient, t]);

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
        <Text style={styles.heroTitle}>{t('app_err_load_wa')}</Text>
        <Text style={styles.heroSub}>{t('app_wa_check_conn')}</Text>
      </View>,
    );
  }

  // LINK-WITH-A-CODE (design waLink): the session is connecting. Linking here
  // is always the typed pairing-code flow, so show the code the worker minted
  // - with a live countdown and the number it is for - or, until it is ready,
  // a spinner with a stuck-worker escape. Cancel aborts the attempt.
  if (data.status === 'connecting') {
    const hasSurface = Boolean(data.pairing_code);
    return frame(
      <View style={styles.hero}>
        <Text style={styles.codeTitle}>{t('wa_code_title')}</Text>
        <Text style={styles.breadcrumb}>{t('wa_code_sub')}</Text>
        {data.phone_number ? (
          <Text style={styles.codeFor}>{t('wa_code_for', { number: data.phone_number })}</Text>
        ) : null}
        {data.pairing_code ? (
          // Keyed on the code so a genuinely new code remounts and re-anchors
          // its countdown to the server's mint time.
          <PairingCard key={data.pairing_code} code={data.pairing_code} createdAt={data.pairing_code_created_at} />
        ) : null}
        {!hasSurface ? <ConnectingView isLinking={isLinking} onStartOver={() => void handleLink()} /> : null}
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
        <View style={styles.cancelWrap}>
          <DangerButton title={t('wa_cancel')} onPress={() => void handleUnlink()} disabled={isLinking} />
        </View>
      </View>,
      22,
    );
  }

  const disconnected = data.status === 'disconnected' || data.status === 'banned';

  // DISCONNECTED (design waDiscView): broken-link badge, the last-active
  // line, a plain-language explainer, then an editable number field (prefilled
  // with the disconnected number, so it can be changed) and a Reconnect CTA.
  if (disconnected) {
    const title = t(STATUS_TITLE_KEY[data.status ?? 'disconnected'] ?? 'wa_disconnected');
    const active = lastActiveLabel(data.last_seen_at, t);
    return frame(
      <>
        <View style={styles.hero}>
          <BrokenBadge />
          <Text style={styles.statusTitle}>{title}</Text>
          {active && <Text style={styles.metaLine}>{active}</Text>}
          <Text style={styles.discSub}>{t('wa_disc_sub')}</Text>
        </View>
        {linkError && <Text style={styles.errorText}>{linkError}</Text>}
        <View style={styles.reconnectWrap}>
          <NumberField value={phoneNumber} onChangeText={setPhoneNumber} editable={!isLinking} />
          <SolidButton title={t('wa_reconnect')} onPress={() => void handleLink()} disabled={isLinking} />
        </View>
      </>,
    );
  }

  // LINKED (design waNotLink): ✓ badge, number, "Active just now", the
  // reply-only reassurance card, Re-link device. The design's demo-only
  // "Simulate a disconnection" link is deliberately not shipped (owner
  // request): flipping a live provider's screen into a fake outage has no
  // production value.
  if (data.status === 'linked') {
    return frame(
      <>
        <View style={styles.hero}>
          <LinkedBadge />
          <Text style={styles.statusTitle}>{t('wa_linked')}</Text>
          {data.phone_number && <Text style={styles.phone}>{data.phone_number}</Text>}
          <Text style={styles.metaLine}>{t('wa_last_seen')}</Text>
        </View>

        <View style={styles.replyCard}>
          <View style={styles.replyDot} />
          <Text style={styles.replyText}>{t('wa_reply_only')}</Text>
        </View>

        {linkError && <Text style={styles.errorText}>{linkError}</Text>}

        <View style={styles.relinkWrap}>
          {relinking ? (
            // Re-link reveals the editable number so the provider can point the
            // link at a different number before committing.
            <>
              <NumberField value={phoneNumber} onChangeText={setPhoneNumber} editable={!isLinking} />
              <SolidButton title={t('app_wa_link_cta')} onPress={() => void handleLink()} disabled={isLinking} />
            </>
          ) : (
            <OutlineButton title={t('wa_relink')} onPress={() => setRelinking(true)} disabled={isLinking} />
          )}
        </View>

        <View style={styles.dangerWrap}>
          <DangerButton title={t('wa_disconnect')} onPress={() => void handleUnlink()} disabled={isLinking} />
        </View>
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
        <Text style={styles.statusTitle}>{t('app_wa_not_linked')}</Text>
        <Text style={styles.discSub}>{t('app_wa_not_linked_sub')}</Text>
      </View>
      <View style={styles.linkCard}>
        <Text style={styles.heroSub}>{t('app_wa_enter_number')}</Text>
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
        {isLinking && <Text style={styles.heroSub}>{t('app_wa_starting_link')}</Text>}
        <SolidButton title={t('app_wa_link_cta')} onPress={() => void handleLink()} disabled={isLinking} />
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
    gap: 12,
  },
  reconnectWrap: {
    marginTop: 22,
    gap: 12,
  },
  dangerWrap: {
    marginTop: 6,
    alignItems: 'center',
  },
  cancelWrap: {
    marginTop: 14,
  },
  // Editable number field (re-link / reconnect).
  numberField: {
    width: '100%',
    gap: 8,
  },
  numberLabel: {
    fontFamily: fonts.bodySemibold,
    fontSize: 12.5,
    color: colors.t2,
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
  // Link-with-a-code.
  codeTitle: {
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
  codeFor: {
    fontFamily: fonts.mono,
    fontSize: 13.5,
    letterSpacing: 0.3,
    color: colors.t2,
    textAlign: 'center',
    marginTop: 10,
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
  btnDanger: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDangerText: {
    fontFamily: fonts.bodySemibold,
    fontSize: 14,
    color: colors.danger,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
