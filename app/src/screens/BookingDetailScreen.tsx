import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchBookingDetail, updateBooking } from '../api/bookings';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, SheetUp } from '../components/anim';
import { TeardropDot } from '../components/Glyphs';
import '../i18n';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';
import { colors, em, fonts } from '../theme';
import { addressLine } from '../utils/address';
import { calendarStateOf, isPastSlot } from '../utils/bookingDisplay';
import { useAiBlocked } from '../hooks/useAiBlocked';

// Booking detail, ported from the posé booking sheet (bkOpen): the design
// presents it as a bottom sheet that slides up over a scrim, not a full
// page. So we render a dim scrim (tap to dismiss) with a grabber-topped
// card anchored to the bottom, animated in with `sheetUp .22s ease`.
// Inside: a status pill, serif customer name, service, sage "when", then
// Confirm / Open chat / View contact / Reschedule / Cancel actions.
// SPEC.md 10.4 - the provider is never blocked by the AI flow. Copy
// comes from the i18n resources (design bk_*/st_* keys plus app_*
// additions).

// "when" line, ported from the design's `bkWhen = today + ' · ' + time`:
// a relative day ("Today · 15:00") when the slot is today, else a short
// weekday/date label ("Tue, Jul 22 · 15:00"). Time is the slot's local
// time; both formatters follow the app language, not the device locale.
function whenLabel(startsAt: string, t: TFunction, dayFmt: Intl.DateTimeFormat, timeFmt: Intl.DateTimeFormat): string {
  const start = new Date(startsAt);
  const now = new Date();
  const isToday =
    start.getFullYear() === now.getFullYear() && start.getMonth() === now.getMonth() && start.getDate() === now.getDate();
  const dayPart = isToday ? t('today') : dayFmt.format(start);
  return `${dayPart} · ${timeFmt.format(start)}`;
}

// Booking state -> pill label + accent, ported from the prototype's
// booking-sheet map: confirmed [sage, sage-dim], tentative [amber, s2],
// awaiting [amber, amber-dim], anything else the muted [t2, s2] fallback.
// Tentative covers every client-side hold; Awaiting is specifically the
// provider-approval state. Labels are the design's st_* strings.
const TENTATIVE_STATES = ['tentative', 'awaiting_customer_confirmation', 'rescheduled_pending'];

// The status pill routes through the shared calendarStateOf so the sheet
// can never contradict the calendar for the same booking (checklist 11:
// a booking reads the same everywhere). completed / no_show are terminal
// outcomes the sheet names explicitly; everything else takes the
// degradation-aware bucket (past holds -> cancelled, awaiting -> tentative
// while the AI is blocked).
function statusFor(
  state: string,
  endsAt: string,
  aiBlocked: boolean,
  t: TFunction,
  now: Date = new Date(),
): { label: string; color: string; bg: string } {
  if (state === 'completed') return { label: t('st_completed'), color: colors.t2, bg: colors.s2 };
  if (state === 'no_show') return { label: t('st_noshow'), color: colors.t2, bg: colors.s2 };
  switch (calendarStateOf(state, endsAt, now, aiBlocked)) {
    case 'confirmed':
      return { label: t('st_confirmed'), color: colors.sage, bg: colors.sageDim };
    case 'awaiting':
      return { label: t('st_awaiting'), color: colors.amber, bg: colors.amberDim };
    case 'tentative':
      return { label: t('st_tentative'), color: colors.amber, bg: colors.s2 };
    default:
      return { label: t('st_cancelled'), color: colors.t2, bg: colors.s2 };
  }
}

export function BookingDetailScreen() {
  const { t, i18n } = useTranslation();
  const route = useRoute<RouteProp<CalendarStackParamList, 'BookingDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'BookingDetail'>>();
  const insets = useSafeAreaInsets();
  const { bookingId } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['booking', bookingId];
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => fetchBookingDetail(client, bookingId) });
  const { blocked: aiBlocked } = useAiBlocked();
  // The address row reads the CURRENT studio address, not a booking
  // snapshot (that snapshot only exists in the customer history list -
  // ADDRESS_CHANGE.md section 6): a booking's location is always "wherever
  // the studio is today", never frozen at confirmation time.
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const hasAddress = !!(tenant?.addr_street?.trim() && tenant?.addr_city?.trim());
  const addressValue = addressLine(tenant?.addr_street, tenant?.addr_zip, tenant?.addr_city);

  // "when" formatters follow the app language, not the device locale.
  const lang = i18n.language;
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: 'short', month: 'short', day: 'numeric' }), [lang]);
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }), [lang]);

  const closeSheet = () => navigation.goBack();

  if (isLoading) {
    return (
      <Sheet onClose={closeSheet} insetBottom={insets.bottom}>
        <View style={styles.centerPad}>
          <ActivityIndicator color={colors.sage} />
        </View>
      </Sheet>
    );
  }

  if (isError || !data) {
    return (
      <Sheet onClose={closeSheet} insetBottom={insets.bottom}>
        <View style={styles.centerPad}>
          <Text style={styles.errorText}>{t('app_err_load_booking')}</Text>
        </View>
      </Sheet>
    );
  }

  const status = statusFor(data.state, data.ends_at, aiBlocked, t);
  const isCancelled = data.state.startsWith('cancelled');
  // Completed / no-show / cancelled are final outcomes: nothing to
  // confirm or cancel any more.
  const isFinal = isCancelled || data.state === 'completed' || data.state === 'no_show';
  // The design's bkCanConfirm (state !== confirmed), narrowed for real
  // data: only a live hold can be confirmed - a slot that already ended
  // cannot (reschedule it instead).
  const isHold = data.state === 'confirmation_pending_approval' || TENTATIVE_STATES.includes(data.state);
  const canConfirm = isHold && !isPastSlot(data.ends_at);
  const onChanged = () => void queryClient.invalidateQueries({ queryKey });
  const customerName = data.customer_name ?? t('app_unknown_customer');

  return (
    <Sheet onClose={closeSheet} insetBottom={insets.bottom}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <View style={styles.eyebrowRow}>
          <Text style={styles.eyebrow}>{t('bk_title')}</Text>
          <View style={[styles.pill, { backgroundColor: status.bg }]}>
            <Text testID="booking-status" accessibilityLabel={data.state} style={[styles.pillText, { color: status.color }]}>
              {status.label}
            </Text>
          </View>
        </View>

        <Pressable onPress={() => navigation.navigate('CustomerSheet', { customerId: data.customer_id, customerName })}>
          <Text style={styles.name}>{customerName}</Text>
        </Pressable>
        <Text style={styles.service}>{data.service_name ?? t('app_unknown_service')}</Text>
        <Text style={styles.when}>{whenLabel(data.starts_at, t, dayFmt, timeFmt)}</Text>

        {/* Hidden entirely when the provider has no address on file
            (ADDRESS_CHANGE.md section 6), not just when it is loading. */}
        {hasAddress && (
          <View style={styles.addressRow} testID="booking-address-row">
            <TeardropDot size={9} color={colors.sage} />
            <Text style={styles.addressText}>{addressValue}</Text>
            <Text style={styles.addressSrc}>{t('addr_from_settings')}</Text>
          </View>
        )}

        <BookingActions
          bookingId={bookingId}
          startsAt={data.starts_at}
          conversationId={data.conversation_id}
          customerId={data.customer_id}
          customerName={data.customer_name}
          canConfirm={canConfirm}
          isCancelled={isCancelled}
          isFinal={isFinal}
          client={client}
          onChanged={onChanged}
        />
      </ScrollView>
    </Sheet>
  );
}

// Scrim + bottom-anchored card with the design's grabber handle and
// `sheetUp` entrance. The scrim behind is tappable to dismiss (mirrors
// the prototype's full-bleed close button under the sheet).
function Sheet({ children, onClose, insetBottom }: { children: ReactNode; onClose: () => void; insetBottom: number }) {
  const { t } = useTranslation();
  return (
    <View style={styles.scrim}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('app_close_booking')} />
      <SheetUp style={[styles.sheet, { paddingBottom: 18 + insetBottom }]}>
        <View style={styles.grabber} />
        {children}
      </SheetUp>
    </View>
  );
}

function BookingActions({
  bookingId,
  startsAt,
  conversationId,
  customerId,
  customerName,
  canConfirm,
  isCancelled,
  isFinal,
  client,
  onChanged,
}: {
  bookingId: string;
  startsAt: string;
  conversationId: string | null;
  customerId: string;
  customerName: string | null;
  canConfirm: boolean;
  isCancelled: boolean;
  isFinal: boolean;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'BookingDetail'>>();
  const tabNav = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);
  const resolvedName = customerName ?? t('app_unknown_customer');

  async function runAction(action: () => Promise<unknown>) {
    setIsSubmitting(true);
    setHasError(false);
    try {
      await action();
      onChanged();
    } catch {
      setHasError(true);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <View style={styles.actions}>
      {canConfirm && (
        <PrimaryButton label={t('bk_confirm')} disabled={isSubmitting} onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'confirmed' }))} />
      )}
      <View style={styles.actionRow}>
        {conversationId && (
          <SecondaryButton
            label={t('bk_chat')}
            onPress={() => tabNav?.navigate('InboxStack', { screen: 'Conversation', params: { conversationId, customerName: resolvedName } })}
          />
        )}
        <SecondaryButton label={t('bk_customer')} onPress={() => navigation.navigate('CustomerSheet', { customerId, customerName: resolvedName })} />
      </View>
      {/* Design's bkReschedule routes to the New booking flow, seeded with
          the slot's date (there is no in-place reschedule surface). */}
      <OutlineButton
        label={t('bk_reschedule')}
        disabled={isCancelled}
        onPress={() => navigation.navigate('NewBooking', { initialDate: startsAt.slice(0, 10) })}
      />
      {!isFinal && (
        <PressableScale onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'cancelled_manual' }))} disabled={isSubmitting} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>{t('bk_cancel')}</Text>
        </PressableScale>
      )}
      {hasError && <Text style={styles.actionError}>{t('app_err_action')}</Text>}
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} restOpacity={disabled ? 0.5 : 1} style={styles.primaryBtn}>
      <Text style={styles.primaryText}>{label}</Text>
    </PressableScale>
  );
}

function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} style={styles.secondaryBtn}>
      <Text style={styles.secondaryText}>{label}</Text>
    </PressableScale>
  );
}

function OutlineButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} restOpacity={disabled ? 0.5 : 1} style={styles.outlineBtn}>
      <Text style={styles.outlineText}>{label}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(5,5,5,0.55)',
  },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.s2,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderTopColor: colors.line2,
    paddingTop: 8,
    paddingHorizontal: 16,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line2,
    alignSelf: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollBody: {
    paddingBottom: 4,
  },
  centerPad: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  errorText: {
    color: colors.t2,
    fontFamily: fonts.body,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  eyebrow: {
    fontSize: 12.5,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(12.5, 0.04),
    textTransform: 'uppercase',
    color: colors.t3,
  },
  pill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  pillText: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(11, 0.03),
    textTransform: 'uppercase',
  },
  name: {
    fontFamily: fonts.serifMedium,
    fontSize: 22,
    color: colors.tx,
  },
  service: {
    fontSize: 13.5,
    color: colors.t2,
    fontFamily: fonts.body,
    marginTop: 3,
  },
  when: {
    fontSize: 13.5,
    color: colors.sage,
    fontFamily: fonts.bodySemibold,
    marginTop: 6,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 9,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 11,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line,
  },
  addressText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    fontFamily: fonts.bodySemibold,
    color: colors.tx,
  },
  addressSrc: {
    flexShrink: 0,
    fontSize: 10,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(10, 0.04),
    textTransform: 'uppercase',
    color: colors.sage,
  },
  actions: {
    marginTop: 16,
    gap: 9,
  },
  // Design: the chat/contact row sits 10px under Confirm (16 above it,
  // 9 between the rows below) - the container gap covers 9, this the +1.
  actionRow: {
    flexDirection: 'row',
    gap: 9,
    marginTop: 1,
  },
  primaryBtn: {
    paddingVertical: 13,
    borderRadius: 13,
    backgroundColor: colors.sage,
    alignItems: 'center',
  },
  primaryText: {
    fontSize: 14.5,
    fontFamily: fonts.bodyBold,
    color: colors.bg,
  },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 13,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 13.5,
    fontFamily: fonts.bodySemibold,
    color: colors.tx,
  },
  outlineBtn: {
    paddingVertical: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
  },
  outlineText: {
    fontSize: 13.5,
    fontFamily: fonts.bodySemibold,
    color: colors.t2,
  },
  cancelBtn: {
    paddingVertical: 12,
    borderRadius: 13,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 13.5,
    fontFamily: fonts.bodySemibold,
    color: colors.danger,
  },
  actionError: {
    fontSize: 13.5,
    color: colors.danger,
    fontFamily: fonts.body,
  },
});
