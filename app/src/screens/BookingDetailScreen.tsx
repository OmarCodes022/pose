import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchBookingDetail, updateBooking } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import { PressableScale, SheetUp } from '../components/anim';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

// Booking detail, ported from the posé booking sheet (bkOpen): the design
// presents it as a bottom sheet that slides up over a scrim, not a full
// page. So we render a dim scrim (tap to dismiss) with a grabber-topped
// card anchored to the bottom, animated in with `sheetUp .22s ease`.
// Inside: a status pill, serif customer name, service, sage "when", then
// Confirm / Open chat / View contact / Reschedule / Cancel actions.
// SPEC.md 10.4 - the provider is never blocked by the AI flow.
const L = {
  title: 'Booking',
  confirm: 'Confirm booking',
  chat: 'Open chat',
  customer: 'View contact',
  reschedule: 'Reschedule',
  cancel: 'Cancel booking',
} as const;

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const whenFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

// Booking state -> pill label + accent. Awaiting covers every
// pre-confirmation state the flow can produce.
function statusFor(state: string): { label: string; color: string; bg: string } {
  if (state === 'confirmed') return { label: 'Confirmed', color: colors.sage, bg: colors.sageDim };
  if (state.startsWith('cancelled')) return { label: 'Cancelled', color: colors.danger, bg: 'rgba(229,143,130,0.14)' };
  if (state === 'tentative' || state.startsWith('awaiting') || state.startsWith('confirmation_pending'))
    return { label: 'Awaiting', color: colors.amber, bg: colors.amberDim };
  return { label: state, color: colors.t2, bg: colors.s2 };
}

export function BookingDetailScreen() {
  const route = useRoute<RouteProp<CalendarStackParamList, 'BookingDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'BookingDetail'>>();
  const insets = useSafeAreaInsets();
  const { bookingId } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['booking', bookingId];
  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => fetchBookingDetail(client, bookingId) });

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
          <Text style={styles.errorText}>Could not load this booking.</Text>
        </View>
      </Sheet>
    );
  }

  const status = statusFor(data.state);
  const isCancelled = data.state.startsWith('cancelled');
  const canConfirm = !isCancelled && data.state !== 'confirmed';
  const onChanged = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <Sheet onClose={closeSheet} insetBottom={insets.bottom}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <View style={styles.eyebrowRow}>
          <Text style={styles.eyebrow}>{L.title}</Text>
          <View style={[styles.pill, { backgroundColor: status.bg }]}>
            <Text testID="booking-status" accessibilityLabel={data.state} style={[styles.pillText, { color: status.color }]}>
              {status.label}
            </Text>
          </View>
        </View>

        <Pressable onPress={() => navigation.navigate('CustomerSheet', { customerId: data.customer_id, customerName: data.customer_name ?? 'Unknown' })}>
          <Text style={styles.name}>{data.customer_name ?? 'Unknown'}</Text>
        </Pressable>
        <Text style={styles.service}>{data.service_name ?? 'Unknown service'}</Text>
        <Text style={styles.when}>{whenFormatter.format(new Date(data.starts_at))}</Text>

        <BookingActions
          bookingId={bookingId}
          conversationId={data.conversation_id}
          customerId={data.customer_id}
          customerName={data.customer_name}
          canConfirm={canConfirm}
          isCancelled={isCancelled}
          client={client}
          onChanged={onChanged}
        />

        <View style={styles.historyBlock}>
          <Text style={styles.historyTitle}>History</Text>
          {data.state_history.map((entry, index) => (
            <Text key={`${entry.state}-${index}`} style={styles.historyRow}>
              {entry.state} · {entry.actor} · {dateTimeFormatter.format(new Date(entry.at))}
            </Text>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

// Scrim + bottom-anchored card with the design's grabber handle and
// `sheetUp` entrance. The scrim behind is tappable to dismiss (mirrors
// the prototype's full-bleed close button under the sheet).
function Sheet({ children, onClose, insetBottom }: { children: ReactNode; onClose: () => void; insetBottom: number }) {
  return (
    <View style={styles.scrim}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close booking" />
      <SheetUp style={[styles.sheet, { paddingBottom: 18 + insetBottom }]}>
        <View style={styles.grabber} />
        {children}
      </SheetUp>
    </View>
  );
}

function BookingActions({
  bookingId,
  conversationId,
  customerId,
  customerName,
  canConfirm,
  isCancelled,
  client,
  onChanged,
}: {
  bookingId: string;
  conversationId: string | null;
  customerId: string;
  customerName: string | null;
  canConfirm: boolean;
  isCancelled: boolean;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'BookingDetail'>>();
  const tabNav = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();
  const [showReschedule, setShowReschedule] = useState(false);
  const [newStartsAt, setNewStartsAt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasError, setHasError] = useState(false);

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
        <PrimaryButton label={L.confirm} disabled={isSubmitting} onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'confirmed' }))} />
      )}
      <View style={styles.actionRow}>
        {conversationId && (
          <SecondaryButton
            label={L.chat}
            onPress={() => tabNav?.navigate('InboxStack', { screen: 'Conversation', params: { conversationId, customerName: customerName ?? 'Unknown' } })}
          />
        )}
        <SecondaryButton label={L.customer} onPress={() => navigation.navigate('CustomerSheet', { customerId, customerName: customerName ?? 'Unknown' })} />
      </View>
      <OutlineButton label={L.reschedule} disabled={isSubmitting || isCancelled} onPress={() => setShowReschedule(true)} />
      {showReschedule && (
        <View style={styles.rescheduleBox}>
          <TextInput
            style={styles.rescheduleInput}
            placeholder="2026-03-06T10:00:00+00:00"
            placeholderTextColor={colors.t3}
            value={newStartsAt}
            onChangeText={setNewStartsAt}
          />
          <PrimaryButton label="Save new time" disabled={isSubmitting} onPress={() => void runAction(() => updateBooking(client, bookingId, { starts_at: newStartsAt }))} />
        </View>
      )}
      {!isCancelled && (
        <PressableScale onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'cancelled_manual' }))} disabled={isSubmitting} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>{L.cancel}</Text>
        </PressableScale>
      )}
      {hasError && <Text style={styles.actionError}>Could not complete this action. Try again.</Text>}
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
    letterSpacing: 0.5,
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
    letterSpacing: 0.33,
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
  actions: {
    marginTop: 16,
    gap: 9,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 9,
  },
  rescheduleBox: {
    gap: 8,
  },
  rescheduleInput: {
    backgroundColor: colors.field,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: colors.tx,
    fontFamily: fonts.body,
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
  historyBlock: {
    marginTop: 18,
    gap: 6,
  },
  historyTitle: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.t3,
  },
  historyRow: {
    fontSize: 12.5,
    color: colors.t3,
    fontFamily: fonts.body,
  },
});
