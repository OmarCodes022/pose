import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import { layoutDayTimeline, timelineHourRange } from '../utils/timelineLayout';

const PX_PER_MINUTE = 1.2;
const HOUR_LABEL_WIDTH = 48;

const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

// SPEC.md section 10.4: a real timeline (not a flat list), tentative
// bookings visually distinct from confirmed, and overlapping bookings
// stacked into their own columns rather than drawn on top of each
// other - the actual layout math lives in utils/timelineLayout.ts so
// it stays unit-testable without rendering anything.
export function DayTimeline({ bookings, onPressBooking }: { bookings: BookingSummary[]; onPressBooking: (bookingId: string) => void }) {
  const { startHour, endHour } = timelineHourRange(bookings);
  const blocks = layoutDayTimeline(bookings);
  const totalMinutes = (endHour - startHour) * 60;
  const gridHeight = totalMinutes * PX_PER_MINUTE;
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

  return (
    <ScrollView>
      <View style={[styles.grid, { height: gridHeight }]}>
        <View style={styles.hourColumn}>
          {hours.map((hour) => (
            <Text key={hour} style={[styles.hourLabel, { top: (hour - startHour) * 60 * PX_PER_MINUTE - 7 }]}>
              {String(hour).padStart(2, '0')}:00
            </Text>
          ))}
        </View>
        <View style={styles.bookingsArea}>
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
                    height: Math.max(block.durationMinutes * PX_PER_MINUTE, 28),
                    left: `${block.column * widthPct}%`,
                    width: `${widthPct}%`,
                  },
                ]}
              >
                <Text style={styles.blockCustomer} numberOfLines={1}>
                  {block.booking.customer_name ?? 'Unknown'}
                </Text>
                <Text style={styles.blockService} numberOfLines={1}>
                  {block.booking.service_name ?? 'Unknown service'} · {timeFormatter.format(new Date(block.booking.starts_at))}
                </Text>
                <Text style={[styles.blockState, isTentative && styles.blockStateTentative]}>{block.booking.state}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {bookings.length === 0 && (
        <View style={styles.emptyState}>
          <Text>No bookings for this day.</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
  },
  hourColumn: {
    width: HOUR_LABEL_WIDTH,
  },
  hourLabel: {
    position: 'absolute',
    fontSize: 11,
    color: '#999999',
  },
  bookingsArea: {
    flex: 1,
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
    borderLeftWidth: 3,
    borderLeftColor: '#34c759',
    borderRadius: 4,
    padding: 4,
    overflow: 'hidden',
  },
  blockTentative: {
    backgroundColor: 'rgba(10, 132, 255, 0.1)',
    borderLeftColor: '#0a84ff',
    borderStyle: 'dashed',
  },
  blockCustomer: {
    fontSize: 12,
    fontWeight: '600',
  },
  blockService: {
    fontSize: 10,
    color: '#666666',
  },
  blockState: {
    fontSize: 9,
    color: '#34c759',
  },
  blockStateTentative: {
    color: '#0a84ff',
  },
  emptyState: {
    padding: 24,
    alignItems: 'center',
  },
});
