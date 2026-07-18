import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fetchBookingDetail, updateBooking } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList, RootTabParamList } from '../navigation/types';

// SPEC.md section 10.4: tap a booking -> state, customer, linked
// conversation, plus manual reschedule/cancel (the provider is never
// blocked by the AI flow).
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function BookingDetailScreen() {
  const route = useRoute<RouteProp<CalendarStackParamList, 'BookingDetail'>>();
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'BookingDetail'>>();
  const { bookingId } = route.params;
  const client = useApiClient();
  const queryClient = useQueryClient();

  const queryKey = ['booking', bookingId];
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchBookingDetail(client, bookingId),
  });

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={styles.center}>
        <Text>Could not load this booking.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.section}>
        <Text style={styles.label}>Customer</Text>
        <Button
          title={data.customer_name ?? 'Unknown'}
          onPress={() =>
            navigation.navigate('CustomerSheet', {
              customerId: data.customer_id,
              customerName: data.customer_name ?? 'Unknown',
            })
          }
        />
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>Service</Text>
        <Text style={styles.value}>{data.service_name ?? 'Unknown service'}</Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>When</Text>
        <Text style={styles.value}>
          {dateTimeFormatter.format(new Date(data.starts_at))} - {dateTimeFormatter.format(new Date(data.ends_at))}
        </Text>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>State</Text>
        <Text style={styles.value}>{data.state}</Text>
      </View>

      {data.conversation_id && <ConversationLink conversationId={data.conversation_id} customerName={data.customer_name} />}

      <BookingActions
        bookingId={bookingId}
        state={data.state}
        client={client}
        onChanged={() => void queryClient.invalidateQueries({ queryKey })}
      />

      <View style={styles.section}>
        <Text style={styles.label}>History</Text>
        {data.state_history.map((entry, index) => (
          <Text key={`${entry.state}-${index}`} style={styles.historyEntry}>
            {entry.state} - {entry.actor} - {dateTimeFormatter.format(new Date(entry.at))}
          </Text>
        ))}
      </View>
    </ScrollView>
  );
}

function ConversationLink({ conversationId, customerName }: { conversationId: string; customerName: string | null }) {
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList>>();
  const parentNavigation = navigation.getParent<BottomTabNavigationProp<RootTabParamList>>();

  return (
    <View style={styles.section}>
      <Text style={styles.label}>Conversation</Text>
      <Button
        title="Open conversation"
        onPress={() =>
          parentNavigation?.navigate('InboxStack', {
            screen: 'Conversation',
            params: { conversationId, customerName: customerName ?? 'Unknown' },
          })
        }
      />
    </View>
  );
}

function BookingActions({
  bookingId,
  state,
  client,
  onChanged,
}: {
  bookingId: string;
  state: string;
  client: ReturnType<typeof useApiClient>;
  onChanged: () => void;
}) {
  const [showRescheduleInput, setShowRescheduleInput] = useState(false);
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

  function handleReschedule() {
    void runAction(() => updateBooking(client, bookingId, { starts_at: newStartsAt }));
  }

  function handleCancel() {
    void runAction(() => updateBooking(client, bookingId, { state: 'cancelled_manual' }));
  }

  const isCancelled = state === 'cancelled_manual';

  return (
    <View style={styles.section}>
      <View style={styles.actionRow}>
        <Button title="Reschedule" onPress={() => setShowRescheduleInput(true)} disabled={isSubmitting || isCancelled} />
        {!isCancelled && <Button title="Cancel booking" onPress={handleCancel} disabled={isSubmitting} />}
      </View>
      {showRescheduleInput && (
        <View style={styles.rescheduleRow}>
          <TextInput
            style={styles.input}
            placeholder="2026-03-06T10:00:00+00:00"
            value={newStartsAt}
            onChangeText={setNewStartsAt}
          />
          <Button title="Save new time" onPress={handleReschedule} disabled={isSubmitting} />
        </View>
      )}
      {hasError && <Text style={styles.error}>Could not complete this action. Try again.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 20,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  section: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    color: '#666666',
  },
  value: {
    fontSize: 16,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  rescheduleRow: {
    gap: 8,
  },
  input: {
    fontSize: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    padding: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
  historyEntry: {
    fontSize: 13,
    color: '#666666',
  },
});
