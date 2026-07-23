import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import { colors, fonts, radius } from '../theme';

// posé calendar week view (screens/calendar.html week mode): one compact
// row per day — the weekday + date on the left, then a wrap of time
// chips coloured by booking state. Tapping the row opens that day;
// tapping a chip opens the booking. The prototype's week view is a chip
// list, not a mini-timeline, so it does not reuse the day-view column
// stacking — the day view keeps that.
const weekdayFormatter = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

// Design copy (L.* English).
const L = { closed: 'Closed' } as const;

function dayNumber(dateKey: string): string {
  return dateKey.slice(8, 10);
}

// Week chip colours, ported from the prototype's weekLayout `C` map:
// [background, dot]. Falls back to a muted chip for any other state.
function chipColors(state: string): { bg: string; dot: string } {
  switch (state) {
    case 'confirmed':
      return { bg: colors.sageDim, dot: colors.sage };
    case 'awaiting':
      return { bg: colors.amberDim, dot: colors.amber };
    case 'tentative':
      return { bg: colors.s1, dot: colors.amber };
    default:
      return { bg: colors.s1, dot: colors.t3 };
  }
}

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
  return (
    <View style={styles.list}>
      {weekDates.map((date) => {
        const dayBookings = [...(bookingsByDate[date] ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        const isSelected = date === selectedDate;
        return (
          <Pressable
            key={date}
            testID={`week-day-${date}`}
            onPress={() => onPressDay(date)}
            style={[styles.row, isSelected && styles.rowSelected]}
          >
            <View style={styles.dateCell}>
              <Text style={[styles.weekday, isSelected && styles.weekdaySelected]}>
                {weekdayFormatter.format(new Date(`${date}T00:00:00Z`)).toUpperCase()}
              </Text>
              <Text style={styles.dateNumber}>{dayNumber(date)}</Text>
            </View>
            <View style={styles.chips}>
              {dayBookings.length === 0 ? (
                <Text style={styles.closed}>{L.closed}</Text>
              ) : (
                dayBookings.map((booking) => {
                  const c = chipColors(booking.state);
                  return (
                    <Pressable
                      key={booking.booking_id}
                      testID={`booking-${booking.booking_id}`}
                      accessibilityLabel={booking.state}
                      onPress={() => onPressBooking(booking.booking_id)}
                      style={[styles.chip, { backgroundColor: c.bg }]}
                    >
                      <View style={[styles.chipDot, { backgroundColor: c.dot }]} />
                      <Text style={styles.chipTime}>{timeFormatter.format(new Date(booking.starts_at))}</Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: 14,
    gap: 3,
  },
  row: {
    flexDirection: 'row',
    gap: 11,
    paddingVertical: 11,
    paddingHorizontal: 9,
    borderRadius: 13,
    alignItems: 'center',
  },
  rowSelected: {
    backgroundColor: colors.sageDim,
  },
  dateCell: {
    width: 40,
    alignItems: 'center',
  },
  weekday: {
    fontSize: 10,
    fontFamily: fonts.bodyBold,
    letterSpacing: 0.8,
    color: colors.t3,
  },
  weekdaySelected: {
    color: colors.sage,
  },
  dateNumber: {
    fontFamily: fonts.serifMedium,
    fontSize: 19,
    color: colors.tx,
    marginTop: 1,
  },
  chips: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  closed: {
    fontSize: 12,
    fontFamily: fonts.serifItalic,
    color: colors.t3,
    paddingVertical: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.sm,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chipTime: {
    fontSize: 11.5,
    fontFamily: fonts.bodySemibold,
    color: colors.t2,
  },
});
