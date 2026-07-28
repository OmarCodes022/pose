import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import '../i18n';
import { colors, em, fonts } from '../theme';
import { calendarStateOf, type CalendarDisplayState } from '../utils/bookingDisplay';

// posé calendar week view (prototype calendar screen, week mode): one
// compact row per day - the weekday + date on the left, then a wrap of
// time chips coloured by booking state. The highlighted row is TODAY
// (prototype weekLayout `d.today` -> sage-dim row + sage weekday), not
// the day the provider last selected. Tapping the row opens that day;
// tapping a chip opens the booking. The prototype's week view is a chip
// list, not a mini-timeline, so it does not reuse the day-view column
// stacking - the day view keeps that.

function dayNumber(dateKey: string): string {
  return dateKey.slice(8, 10);
}

// Week chip colours, ported from the prototype's weekLayout `C` map:
// [background, dot]. Cancelled (which past tentative/awaiting slots
// degrade into) is the muted chip.
function chipColors(state: CalendarDisplayState): { bg: string; dot: string } {
  switch (state) {
    case 'confirmed':
      return { bg: colors.sageDim, dot: colors.sage };
    case 'awaiting':
      return { bg: colors.amberDim, dot: colors.amber };
    case 'tentative':
      return { bg: colors.s1, dot: colors.amber };
    case 'cancelled':
      return { bg: colors.s1, dot: colors.t3 };
  }
}

export function WeekTimeline({
  weekDates,
  bookingsByDate,
  todayDate,
  onPressBooking,
  onPressDay,
  aiBlocked = false,
}: {
  weekDates: string[];
  bookingsByDate: Record<string, BookingSummary[]>;
  /** Blocked-AI gate: degrades awaiting chips to tentative. */
  aiBlocked?: boolean;
  todayDate: string;
  onPressBooking: (bookingId: string) => void;
  onPressDay: (dateKey: string) => void;
}) {
  const { t, i18n } = useTranslation();
  // Weekday abbreviations and chip times follow the app language, not
  // the device locale; rebuilt when the provider switches language.
  const lang = i18n.language;
  const { weekdayFormatter, timeFormatter } = useMemo(
    () => ({
      weekdayFormatter: new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }),
      timeFormatter: new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }),
    }),
    [lang],
  );
  const now = new Date();
  return (
    <View style={styles.list}>
      {weekDates.map((date) => {
        const dayBookings = [...(bookingsByDate[date] ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        const isToday = date === todayDate;
        return (
          <Pressable
            key={date}
            testID={`week-day-${date}`}
            onPress={() => onPressDay(date)}
            style={[styles.row, isToday && styles.rowToday]}
          >
            <View style={styles.dateCell}>
              <Text style={[styles.weekday, isToday && styles.weekdayToday]}>
                {weekdayFormatter.format(new Date(`${date}T00:00:00Z`)).toUpperCase()}
              </Text>
              <Text style={styles.dateNumber}>{dayNumber(date)}</Text>
            </View>
            <View style={styles.chips}>
              {dayBookings.length === 0 ? (
                <Text style={styles.closed}>{t('closed')}</Text>
              ) : (
                dayBookings.map((booking) => {
                  const state = calendarStateOf(booking.state, booking.ends_at, now, aiBlocked);
                  const c = chipColors(state);
                  return (
                    <Pressable
                      key={booking.booking_id}
                      testID={`booking-${booking.booking_id}`}
                      accessibilityLabel={state}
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
  rowToday: {
    backgroundColor: colors.sageDim,
  },
  dateCell: {
    width: 40,
    alignItems: 'center',
  },
  weekday: {
    fontSize: 10,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(10, 0.08),
    color: colors.t3,
  },
  weekdayToday: {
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
    borderRadius: 8,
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
