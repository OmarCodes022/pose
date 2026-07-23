import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchBookingDetail, updateBooking } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';
import { colors, fonts, radius } from '../theme';

// Booking detail, ported from the posé booking sheet (bkOpen): a status
// pill, serif customer name, service, sage "when", then Confirm / Open
// chat / View contact / Reschedule / Cancel actions. SPEC.md 10.4 - the
// provider is never blocked by the AI flow.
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

  const header = (
    <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.s0 }}>
      <Pressable onPress={() => navigation.goBack()} hitSlop={8} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 27, color: colors.sage, marginTop: -3 }}>‹</Text>
      </Pressable>
      <Text style={{ fontSize: 17, fontFamily: fonts.bodyBold, color: colors.tx }}>{L.title}</Text>
    </View>
  );

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.sage} />
        </View>
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.s0 }}>
        {header}
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <Text style={{ color: colors.t2, fontFamily: fonts.body }}>Could not load this booking.</Text>
        </View>
      </View>
    );
  }

  const status = statusFor(data.state);
  const isCancelled = data.state.startsWith('cancelled');
  const canConfirm = !isCancelled && data.state !== 'confirmed';
  const onChanged = () => void queryClient.invalidateQueries({ queryKey });

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      {header}
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 32, gap: 18 }} showsVerticalScrollIndicator={false}>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12.5, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3 }}>{L.title}</Text>
            <View style={{ backgroundColor: status.bg, paddingVertical: 4, paddingHorizontal: 10, borderRadius: radius.md }}>
              <Text testID="booking-status" accessibilityLabel={data.state} style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.4, textTransform: 'uppercase', color: status.color }}>{status.label}</Text>
            </View>
          </View>
          <Pressable onPress={() => navigation.navigate('CustomerSheet', { customerId: data.customer_id, customerName: data.customer_name ?? 'Unknown' })}>
            <Text style={{ fontFamily: fonts.serifMedium, fontSize: 22, color: colors.tx }}>{data.customer_name ?? 'Unknown'}</Text>
          </Pressable>
          <Text style={{ fontSize: 13.5, color: colors.t2, fontFamily: fonts.body }}>{data.service_name ?? 'Unknown service'}</Text>
          <Text style={{ fontSize: 13.5, color: colors.sage, fontFamily: fonts.bodySemibold }}>
            {whenFormatter.format(new Date(data.starts_at))}
          </Text>
        </View>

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

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 11, fontFamily: fonts.bodyBold, letterSpacing: 0.5, textTransform: 'uppercase', color: colors.t3 }}>History</Text>
          {data.state_history.map((entry, index) => (
            <Text key={`${entry.state}-${index}`} style={{ fontSize: 12.5, color: colors.t3, fontFamily: fonts.body }}>
              {entry.state} · {entry.actor} · {dateTimeFormatter.format(new Date(entry.at))}
            </Text>
          ))}
        </View>
      </ScrollView>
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
    <View style={{ gap: 9 }}>
      {canConfirm && (
        <PrimaryButton label={L.confirm} disabled={isSubmitting} onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'confirmed' }))} />
      )}
      <View style={{ flexDirection: 'row', gap: 9 }}>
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
        <View style={{ gap: 8 }}>
          <TextInput
            style={{ backgroundColor: colors.field, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.xl, padding: 12, fontSize: 14, color: colors.tx, fontFamily: fonts.body }}
            placeholder="2026-03-06T10:00:00+00:00"
            placeholderTextColor={colors.t3}
            value={newStartsAt}
            onChangeText={setNewStartsAt}
          />
          <PrimaryButton label="Save new time" disabled={isSubmitting} onPress={() => void runAction(() => updateBooking(client, bookingId, { starts_at: newStartsAt }))} />
        </View>
      )}
      {!isCancelled && (
        <Pressable onPress={() => void runAction(() => updateBooking(client, bookingId, { state: 'cancelled_manual' }))} disabled={isSubmitting} style={{ paddingVertical: 12, alignItems: 'center' }}>
          <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.danger }}>{L.cancel}</Text>
        </Pressable>
      )}
      {hasError && <Text style={{ fontSize: 13.5, color: colors.danger, fontFamily: fonts.body }}>Could not complete this action. Try again.</Text>}
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={{ paddingVertical: 13, borderRadius: radius.xl, backgroundColor: colors.sage, alignItems: 'center', opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 14.5, fontFamily: fonts.bodyBold, color: colors.bg }}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, paddingVertical: 12, borderRadius: radius.xl, backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2, alignItems: 'center' }}>
      <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.tx }}>{label}</Text>
    </Pressable>
  );
}

function OutlineButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={{ paddingVertical: 12, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line2, alignItems: 'center', opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontSize: 13.5, fontFamily: fonts.bodySemibold, color: colors.t2 }}>{label}</Text>
    </Pressable>
  );
}
