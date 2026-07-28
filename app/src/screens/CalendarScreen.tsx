import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchAvailability } from '../api/availability';
import type { BookingSummary } from '../api/bookings';
import { fetchBookings } from '../api/bookings';
import { fetchTenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import { useAiBlocked } from '../hooks/useAiBlocked';
import { PressableScale, ScrIn } from '../components/anim';
import { DayTimeline } from '../components/DayTimeline';
import { WeekTimeline } from '../components/WeekTimeline';
import type { CalendarStackParamList } from '../navigation/types';
import { colors, em, fonts, radius } from '../theme';
import { calendarStateOf } from '../utils/bookingDisplay';
import { dayAvailabilityHours, localDateKeyOf } from '../utils/timelineLayout';
import { addDays, datesInWeek, mondayOfWeek, toDateKey } from '../utils/week';

// posé calendar (screens/calendar.html + today.html), ported 1:1: serif
// header with a Day/Week segmented toggle, a prev/next date nav, then
// either the day timeline (DayTimeline) or the week chip list
// (WeekTimeline), a manual New booking button, and the "what the colours
// mean" legend. All data is the real bookings API; only presentation is
// the design's.
type ViewMode = 'day' | 'week';

// Design copy (L.* English). The prototype's legend has no cancelled
// entry (its demo day never shows one); `exp_cancelled` is app copy in
// the same voice, shown only when a cancelled block is on screen so the
// legend explains every state shown.
const L = {
  calendar: 'Calendar',
  cal_day: 'Day',
  cal_week: 'Week',
  today: 'Today',
  new_booking: 'New booking',
  states_title: 'What the colours mean',
  exp_confirmed: 'Confirmed - the client replied to confirm, so the slot is locked and the AI won’t give it away.',
  exp_tentative: 'Tentative - a slot the AI is holding while it waits for the client to confirm. It can still fall through.',
  exp_awaiting: 'Awaiting you - the AI needs your approval before it confirms this booking.',
  exp_cancelled: 'Cancelled - this booking was called off or fell through, so the slot is free again.',
} as const;

const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
const monthDayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayNumFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', timeZone: 'UTC' });

// Weekday index for a date key, 0=Mon..6=Sun to match availability
// rules' `weekday`. Derived in UTC so it agrees with the UTC date-key
// arithmetic the day-nav helpers use.
function mondayWeekdayOf(dateKey: string): number {
  const utcDay = new Date(`${dateKey}T00:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
  return (utcDay + 6) % 7;
}

function dayLabel(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  return `${weekdayFmt.format(d)} · ${monthDayFmt.format(d)}`;
}

function weekLabel(startKey: string, endKey: string): string {
  const start = new Date(`${startKey}T00:00:00Z`);
  const end = new Date(`${endKey}T00:00:00Z`);
  const sameMonth = startKey.slice(0, 7) === endKey.slice(0, 7);
  const endLabel = sameMonth ? dayNumFmt.format(end) : monthDayFmt.format(end);
  return `${monthDayFmt.format(start)} – ${endLabel}`;
}

export function CalendarScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<CalendarStackParamList, 'CalendarList'>>();
  const client = useApiClient();
  const insets = useSafeAreaInsets();
  const [viewMode, setViewMode] = useState<ViewMode>('day');
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(new Date()));

  const weekStart = mondayOfWeek(selectedDate);
  const weekEnd = addDays(weekStart, 6);
  const rangeFrom = viewMode === 'day' ? selectedDate : weekStart;
  const rangeTo = viewMode === 'day' ? selectedDate : weekEnd;
  const todayKey = toDateKey(new Date());
  const isToday = viewMode === 'day' && selectedDate === todayKey;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['bookings', rangeFrom, rangeTo],
    queryFn: () => fetchBookings(client, rangeFrom, rangeTo),
  });
  const { blocked: aiBlocked } = useAiBlocked();
  const { data: tenant } = useQuery({ queryKey: ['tenant'], queryFn: () => fetchTenantSettings(client) });
  const { data: availability } = useQuery({ queryKey: ['availability'], queryFn: () => fetchAvailability(client) });

  // Open/close hours for the selected day's weekday, feeding the day
  // timeline's visible range (open .. close + 3h). Null when that weekday
  // has no rules (closed) so the timeline falls back to a default window.
  const dayRules = (availability?.weekly_rules ?? []).filter((rule) => rule.weekday === mondayWeekdayOf(selectedDate));
  const availabilityHours = dayAvailabilityHours(dayRules);

  function goToBooking(bookingId: string) {
    navigation.navigate('BookingDetail', { bookingId });
  }

  function goToDay(dateKey: string) {
    setSelectedDate(dateKey);
    setViewMode('day');
  }

  const step = viewMode === 'day' ? 1 : 7;
  // Whether any block on screen renders as the muted cancelled bucket
  // (real cancellations, or past holds degraded by the hard rule) - the
  // legend then explains that state too.
  const showsCancelled = (data ?? []).some((b) => calendarStateOf(b.state, b.ends_at, new Date(), aiBlocked) === 'cancelled');

  return (
    <View style={{ flex: 1, backgroundColor: colors.s0 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* Whole screen enters with the design's `scrIn .3s ease`. */}
        <ScrIn style={styles.screen}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>{tenant?.business_name ?? ' '}</Text>
              <Text style={styles.title}>{L.calendar}</Text>
            </View>
            <View style={styles.toggle}>
              <PressableScale onPress={() => setViewMode('day')} style={[styles.toggleBtn, viewMode === 'day' && styles.toggleBtnActive]}>
                <Text style={[styles.toggleText, viewMode === 'day' && styles.toggleTextActive]}>{L.cal_day}</Text>
              </PressableScale>
              <PressableScale onPress={() => setViewMode('week')} style={[styles.toggleBtn, viewMode === 'week' && styles.toggleBtnActive]}>
                <Text style={[styles.toggleText, viewMode === 'week' && styles.toggleTextActive]}>{L.cal_week}</Text>
              </PressableScale>
            </View>
          </View>

          {/* Date nav */}
          <View style={styles.dateNav}>
            <PressableScale testID="cal-prev" scaleTo={0.9} onPress={() => setSelectedDate((d) => addDays(d, -step))} style={styles.navBtn}>
              <Text style={styles.navGlyph}>‹</Text>
            </PressableScale>
            <View style={styles.dateLabelRow}>
              <Text style={styles.dateLabel}>{viewMode === 'day' ? dayLabel(selectedDate) : weekLabel(weekStart, weekEnd)}</Text>
              {isToday && (
                <View style={styles.todayPill}>
                  <Text style={styles.todayPillText}>{L.today}</Text>
                </View>
              )}
            </View>
            <PressableScale testID="cal-next" scaleTo={0.9} onPress={() => setSelectedDate((d) => addDays(d, step))} style={styles.navBtn}>
              <Text style={styles.navGlyph}>›</Text>
            </PressableScale>
          </View>

          {/* Body */}
          {isLoading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.sage} />
            </View>
          ) : isError ? (
            <View style={styles.center}>
              <Text style={styles.errorText}>Could not load bookings.</Text>
            </View>
          ) : viewMode === 'day' ? (
            <DayTimeline bookings={data ?? []} onPressBooking={goToBooking} isToday={isToday} availabilityHours={availabilityHours} aiBlocked={aiBlocked} />
          ) : (
            <WeekTimeline
              weekDates={datesInWeek(weekStart)}
              bookingsByDate={groupByLocalDate(data ?? [])}
              todayDate={todayKey}
              onPressBooking={goToBooking}
              onPressDay={goToDay}
              aiBlocked={aiBlocked}
            />
          )}

          {/* New booking */}
          <View style={styles.newBookingWrap}>
            <PressableScale onPress={() => navigation.navigate('NewBooking', { initialDate: selectedDate })} style={styles.newBookingBtn}>
              <Text style={styles.newBookingPlus}>+</Text>
              <Text style={styles.newBookingText}>{L.new_booking}</Text>
            </PressableScale>
          </View>

          {/* Legend. The three prototype rows are always present; the
              cancelled row appears only while a cancelled/degraded block
              is actually on screen, so the legend explains every state
              shown without inventing a permanent fourth row. */}
          <View style={styles.legend}>
            <Text style={styles.legendTitle}>{L.states_title}</Text>
            <View style={{ gap: 12 }}>
              <LegendRow swatch={<View style={[styles.swatch, styles.swatchConfirmed]} />} text={L.exp_confirmed} />
              <LegendRow swatch={<View style={[styles.swatch, styles.swatchTentative]} />} text={L.exp_tentative} />
              {!aiBlocked && <LegendRow swatch={<View style={[styles.swatch, styles.swatchAwaiting]} />} text={L.exp_awaiting} />}
              {showsCancelled && <LegendRow swatch={<View style={[styles.swatch, styles.swatchCancelled]} />} text={L.exp_cancelled} />}
            </View>
          </View>
        </ScrIn>
      </ScrollView>
    </View>
  );
}

function LegendRow({ swatch, text }: { swatch: ReactNode; text: string }) {
  return (
    <View style={styles.legendRow}>
      {swatch}
      <Text style={styles.legendText}>{text}</Text>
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
  // Design wraps the whole calendar in `animation:scrIn .3s ease;padding-bottom:16px`.
  screen: {
    paddingBottom: 16,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(11, 0.16),
    textTransform: 'uppercase',
    color: colors.t3,
  },
  title: {
    fontFamily: fonts.serifMedium,
    fontSize: 31,
    letterSpacing: 0.2,
    marginTop: 3,
    color: colors.tx,
  },
  toggle: {
    flexDirection: 'row',
    backgroundColor: colors.s2,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.lg,
    padding: 3,
    gap: 2,
  },
  toggleBtn: {
    paddingVertical: 6,
    paddingHorizontal: 13,
    borderRadius: 8,
  },
  toggleBtnActive: {
    backgroundColor: colors.tx,
  },
  toggleText: {
    fontSize: 12.5,
    fontFamily: fonts.bodySemibold,
    color: colors.t2,
  },
  toggleTextActive: {
    color: colors.bg,
  },
  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.round,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navGlyph: {
    fontSize: 16,
    lineHeight: 20,
    color: colors.t2,
  },
  dateLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  dateLabel: {
    fontSize: 15,
    fontFamily: fonts.bodySemibold,
    letterSpacing: 0.15,
    color: colors.tx,
  },
  todayPill: {
    backgroundColor: colors.sageDim,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
  },
  todayPillText: {
    fontSize: 10.5,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(10.5, 0.04),
    textTransform: 'uppercase',
    color: colors.sage,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  errorText: {
    fontSize: 14,
    fontFamily: fonts.body,
    color: colors.t2,
  },
  newBookingWrap: {
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  newBookingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: colors.line2,
  },
  newBookingPlus: {
    fontSize: 17,
    color: colors.sage,
  },
  newBookingText: {
    fontSize: 14,
    fontFamily: fonts.bodySemibold,
    color: colors.sage,
  },
  // Design: margin 22px 18px 4px, padding 16, radius 16.
  legend: {
    marginHorizontal: 18,
    marginTop: 22,
    marginBottom: 4,
    padding: 16,
    borderRadius: radius.cardLg,
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line,
  },
  legendTitle: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(11, 0.13),
    textTransform: 'uppercase',
    color: colors.t3,
    marginBottom: 12,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 11,
  },
  legendText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: fonts.body,
    color: colors.t2,
    lineHeight: 18.75, // design line-height 1.5 on 12.5px
  },
  swatch: {
    width: 13,
    height: 13,
    borderRadius: 3,
    marginTop: 2,
  },
  swatchConfirmed: {
    backgroundColor: colors.sageDim,
    borderLeftWidth: 3,
    borderLeftColor: colors.sage,
  },
  swatchTentative: {
    backgroundColor: colors.s2,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.amber,
  },
  swatchAwaiting: {
    backgroundColor: colors.amberDim,
    borderLeftWidth: 3,
    borderLeftColor: colors.amber,
  },
  // Matches the muted cancelled block/chip (s1 + line2 border).
  swatchCancelled: {
    backgroundColor: colors.s1,
    borderWidth: 1,
    borderColor: colors.line2,
  },
});
