import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import { layoutDayTimeline, timelineHourRange } from '../utils/timelineLayout';

const PX_PER_MINUTE = 1;
const HOUR_LABEL_WIDTH = 40;
const DAY_COLUMN_WIDTH = 120;
const HEADER_HEIGHT = 40;

const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });

function dayNumber(dateKey: string): string {
  return dateKey.slice(8, 10);
}

// Week view (SPEC.md section 10.4): 7 day columns side by side,
// sharing one hour scale so a booking at the same time of day lines
// up visually across days. Each column reuses the exact same overlap
// clustering as DayTimeline so tentative-vs-confirmed stacking looks
// and behaves identically whether the provider is looking at one day
// or the whole week.
export function WeekTimeline({
  weekDates,
  bookingsByDate,
  selectedDate,
  onPressBooking,
  onPressDay,
}: {
  weekDates: string[];
  bookingsByDate: Record<string, BookingSummary[]>;
  selectedDate: string;
  onPressBooking: (bookingId: string) => void;
  onPressDay: (dateKey: string) => void;
}) {
  const allBookings = weekDates.flatMap((date) => bookingsByDate[date] ?? []);
  const { startHour, endHour } = timelineHourRange(allBookings);
  const totalMinutes = (endHour - startHour) * 60;
  const gridHeight = totalMinutes * PX_PER_MINUTE;
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

  return (
    <ScrollView>
      <View style={styles.row}>
        <View style={styles.hourColumn}>
          <View style={{ height: HEADER_HEIGHT }} />
          <View style={{ height: gridHeight }}>
            {hours.map((hour) => (
              <Text key={hour} style={[styles.hourLabel, { top: (hour - startHour) * 60 * PX_PER_MINUTE - 6 }]}>
                {String(hour).padStart(2, '0')}h
              </Text>
            ))}
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.row}>
            {weekDates.map((date) => {
              const blocks = layoutDayTimeline(bookingsByDate[date] ?? []);
              const isSelected = date === selectedDate;
              return (
                <View key={date} style={styles.dayColumn}>
                  <Pressable testID={`week-day-${date}`} onPress={() => onPressDay(date)} style={[styles.dayHeader, isSelected && styles.dayHeaderSelected]}>
                    <Text style={styles.dayHeaderWeekday}>{weekdayFormatter.format(new Date(`${date}T00:00:00Z`))}</Text>
                    <Text style={styles.dayHeaderNumber}>{dayNumber(date)}</Text>
                  </Pressable>
                  <View style={[styles.dayBody, { height: gridHeight }]}>
                    {hours.map((hour) => (
                      <View key={hour} style={[styles.hourLine, { top: (hour - startHour) * 60 * PX_PER_MINUTE }]} />
                    ))}
                    {blocks.map((block) => {
                      const isTentative = block.booking.state === 'tentative';
                      const widthPct = 100 / block.columnCount;
                      return (
                        <Pressable
                          key={block.booking.booking_id}
                          testID={`booking-${block.booking.booking_id}`}
                          onPress={() => onPressBooking(block.booking.booking_id)}
                          style={[
                            styles.block,
                            isTentative && styles.blockTentative,
                            {
                              top: (block.startMinutes - startHour * 60) * PX_PER_MINUTE,
                              height: Math.max(block.durationMinutes * PX_PER_MINUTE, 18),
                              left: `${block.column * widthPct}%`,
                              width: `${widthPct}%`,
                            },
                          ]}
                        >
                          <Text style={styles.blockText} numberOfLines={1}>
                            {block.booking.customer_name ?? 'Unknown'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  hourColumn: {
    width: HOUR_LABEL_WIDTH,
  },
  hourLabel: {
    position: 'absolute',
    fontSize: 10,
    color: '#999999',
  },
  dayColumn: {
    width: DAY_COLUMN_WIDTH,
  },
  dayHeader: {
    height: HEADER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  dayHeaderSelected: {
    backgroundColor: 'rgba(10, 132, 255, 0.08)',
  },
  dayHeaderWeekday: {
    fontSize: 11,
    color: '#666666',
    textTransform: 'uppercase',
  },
  dayHeaderNumber: {
    fontSize: 15,
    fontWeight: '600',
  },
  dayBody: {
    position: 'relative',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: '#e0e0e0',
  },
  hourLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e0e0e0',
  },
  block: {
    position: 'absolute',
    backgroundColor: 'rgba(52, 199, 89, 0.15)',
    borderLeftWidth: 2,
    borderLeftColor: '#34c759',
    borderRadius: 3,
    paddingHorizontal: 3,
    overflow: 'hidden',
  },
  blockTentative: {
    backgroundColor: 'rgba(10, 132, 255, 0.1)',
    borderLeftColor: '#0a84ff',
    borderStyle: 'dashed',
  },
  blockText: {
    fontSize: 9,
    fontWeight: '600',
  },
});
