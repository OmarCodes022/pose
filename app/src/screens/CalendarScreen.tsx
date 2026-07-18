import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchBookings, type BookingSummary } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import type { CalendarStackParamList } from '../navigation/types';

// SPEC.md section 10.4: day view, tentative visually distinct from
// confirmed, tap a booking for detail, manual create. A true
// timeline/overlap-stacking grid and week view are a later polish
// pass - this is a chronological day list, which already covers the
// core "see today, tap a booking, create one" loop.
function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(dateKey: string, delta: number): string {
  const next = new Date(`${dateKey}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + delta);
  return toDateKey(next);
}

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

function formatTimeRange(startsAt: string, endsAt: string): string {
  return `${timeFormatter.format(new Date(startsAt))} - ${timeFormatter.format(new Date(endsAt))}`;
}

export function CalendarScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'CalendarList'>>();
  const client = useApiClient();
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));

  const { data, isLoading, isError } = useQuery({
    queryKey: ['bookings', selectedDate],
    queryFn: () => fetchBookings(client, selectedDate, selectedDate),
  });

  return (
    <View style={styles.container}>
      <View style={styles.dateNav}>
        <Button title="< Prev" onPress={() => setSelectedDate((d) => addDays(d, -1))} />
        <Text style={styles.dateLabel}>{selectedDate}</Text>
        <Button title="Next >" onPress={() => setSelectedDate((d) => addDays(d, 1))} />
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <Text>Could not load bookings.</Text>
        </View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => item.booking_id}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text>No bookings for this day.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <BookingRow item={item} onPress={() => navigation.navigate('BookingDetail', { bookingId: item.booking_id })} />
          )}
        />
      )}

      <View style={styles.newBookingRow}>
        <Button title="New booking" onPress={() => navigation.navigate('NewBooking', { initialDate: selectedDate })} />
      </View>
    </View>
  );
}

function BookingRow({ item, onPress }: { item: BookingSummary; onPress: () => void }) {
  const isTentative = item.state === 'tentative';
  return (
    <Pressable onPress={onPress} testID={`booking-${item.booking_id}`} style={[styles.row, isTentative && styles.rowTentative]}>
      <Text style={styles.time}>{formatTimeRange(item.starts_at, item.ends_at)}</Text>
      <View style={styles.rowContent}>
        <Text style={styles.customerName}>{item.customer_name ?? 'Unknown'}</Text>
        <Text style={styles.serviceName}>{item.service_name ?? 'Unknown service'}</Text>
      </View>
      <Text style={[styles.stateLabel, isTentative && styles.stateLabelTentative]}>{item.state}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  dateLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  rowTentative: {
    backgroundColor: 'rgba(10, 132, 255, 0.06)',
    borderStyle: 'dashed',
  },
  time: {
    fontSize: 13,
    color: '#666666',
    width: 88,
  },
  rowContent: {
    flex: 1,
  },
  customerName: {
    fontSize: 16,
    fontWeight: '600',
  },
  serviceName: {
    fontSize: 14,
    color: '#666666',
  },
  stateLabel: {
    fontSize: 12,
    color: '#34c759',
  },
  stateLabelTentative: {
    color: '#0a84ff',
  },
  newBookingRow: {
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
  },
});
