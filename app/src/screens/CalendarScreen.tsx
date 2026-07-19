import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, View } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import { fetchBookings } from '../api/bookings';
import { useApiClient } from '../api/useApiClient';
import { DayTimeline } from '../components/DayTimeline';
import { WeekTimeline } from '../components/WeekTimeline';
import type { CalendarStackParamList } from '../navigation/types';
import { localDateKeyOf } from '../utils/timelineLayout';
import { addDays, datesInWeek, mondayOfWeek, toDateKey } from '../utils/week';

// SPEC.md section 10.4: day and week views, tentative bookings
// visually distinct from confirmed with real overlap stacking (both
// live in DayTimeline/WeekTimeline, sharing the same layout math from
// utils/timelineLayout.ts), tap a booking for detail, manual create.
type ViewMode = 'day' | 'week';

export function CalendarScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'CalendarList'>>();
  const client = useApiClient();
  const [viewMode, setViewMode] = useState<ViewMode>('day');
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));

  const weekStart = mondayOfWeek(selectedDate);
  const weekEnd = addDays(weekStart, 6);
  const rangeFrom = viewMode === 'day' ? selectedDate : weekStart;
  const rangeTo = viewMode === 'day' ? selectedDate : weekEnd;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['bookings', rangeFrom, rangeTo],
    queryFn: () => fetchBookings(client, rangeFrom, rangeTo),
  });

  function goToBooking(bookingId: string) {
    navigation.navigate('BookingDetail', { bookingId });
  }

  function goToDay(dateKey: string) {
    setSelectedDate(dateKey);
    setViewMode('day');
  }

  return (
    <View style={styles.container}>
      <View style={styles.viewModeRow}>
        <Button title="Day" onPress={() => setViewMode('day')} disabled={viewMode === 'day'} />
        <Button title="Week" onPress={() => setViewMode('week')} disabled={viewMode === 'week'} />
      </View>

      <View style={styles.dateNav}>
        {viewMode === 'day' ? (
          <>
            <Button title="< Prev" onPress={() => setSelectedDate((d) => addDays(d, -1))} />
            <Text style={styles.dateLabel}>{selectedDate}</Text>
            <Button title="Next >" onPress={() => setSelectedDate((d) => addDays(d, 1))} />
          </>
        ) : (
          <>
            <Button title="< Prev" onPress={() => setSelectedDate((d) => addDays(d, -7))} />
            <Text style={styles.dateLabel}>
              {weekStart} - {weekEnd}
            </Text>
            <Button title="Next >" onPress={() => setSelectedDate((d) => addDays(d, 7))} />
          </>
        )}
      </View>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <Text>Could not load bookings.</Text>
        </View>
      ) : viewMode === 'day' ? (
        <DayTimeline bookings={data ?? []} onPressBooking={goToBooking} />
      ) : (
        <WeekTimeline
          weekDates={datesInWeek(weekStart)}
          bookingsByDate={groupByLocalDate(data ?? [])}
          selectedDate={selectedDate}
          onPressBooking={goToBooking}
          onPressDay={goToDay}
        />
      )}

      <View style={styles.newBookingRow}>
        <Button title="New booking" onPress={() => navigation.navigate('NewBooking', { initialDate: selectedDate })} />
      </View>
    </View>
  );
}

function groupByLocalDate(bookings: BookingSummary[]): Record<string, BookingSummary[]> {
  const grouped: Record<string, BookingSummary[]> = {};
  for (const booking of bookings) {
    const key = localDateKeyOf(booking.starts_at);
    (grouped[key] ??= []).push(booking);
  }
  return grouped;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  viewModeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 8,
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
  newBookingRow: {
    padding: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e0e0e0',
  },
});
