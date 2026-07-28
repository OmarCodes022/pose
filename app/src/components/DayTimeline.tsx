import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import type { BookingSummary } from '../api/bookings';
import '../i18n';
import { colors, em, fonts, radius } from '../theme';
import { calendarStateOf, type CalendarDisplayState } from '../utils/bookingDisplay';
import { layoutDayTimeline, timelineHourRange, type DayAvailabilityHours } from '../utils/timelineLayout';
import { PulseGlow } from './anim';

// posé calendar day agenda (prototype calendar screen, day mode): a real
// timeline (not a flat list) drawn on the design's hour grid - tentative
// bookings visually distinct from confirmed, overlapping bookings stacked
// into their own columns, an optional now-line when the day on screen is
// today. The layout math lives in utils/timelineLayout.ts so it stays
// unit-testable without rendering; this file is pure presentation.
// Design hour grid is 58px per row (calHours: hour lines at top:i*58), so
// a minute is 58/60px - keeps our real-duration blocks on the exact grid
// the prototype draws. A block's height is its duration minus a 6px slot
// gap (dayLayout: 60 min -> h 52, 90 -> 81, 45 -> 38), and blocks start
// 8px right of the hour lines (lines at left 44, blocks at left 52).
const PX_PER_MINUTE = 58 / 60;
const HOUR_LABEL_WIDTH = 44;
const BLOCK_INSET = 8;
const BLOCK_GAP = 6;
const MIN_BLOCK_HEIGHT = 34;

// Booking-block styling per display state, ported from the prototype's
// dayLayout `S` map. Confirmed and awaiting carry a coloured left edge;
// tentative is a dashed amber outline with no edge; cancelled (which past
// tentative/awaiting slots degrade into) is a muted card.
function blockStyle(state: CalendarDisplayState): ViewStyle {
  switch (state) {
    case 'confirmed':
      return { backgroundColor: colors.sageDim, borderWidth: 1, borderColor: 'rgba(168,198,160,0.32)', borderLeftWidth: 3, borderLeftColor: colors.sage };
    case 'awaiting':
      return { backgroundColor: colors.amberDim, borderWidth: 1, borderColor: 'rgba(226,192,138,0.4)', borderLeftWidth: 3, borderLeftColor: colors.amber };
    case 'tentative':
      return { backgroundColor: colors.s1, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(226,192,138,0.7)' };
    case 'cancelled':
      return { backgroundColor: colors.s1, borderWidth: 1, borderColor: colors.line2 };
  }
}

export function DayTimeline({
  bookings,
  onPressBooking,
  isToday = false,
  availabilityHours = null,
  aiBlocked = false,
}: {
  bookings: BookingSummary[];
  onPressBooking: (bookingId: string) => void;
  isToday?: boolean;
  /** Blocked-AI gate: degrades awaiting blocks to tentative. */
  aiBlocked?: boolean;
  availabilityHours?: DayAvailabilityHours | null;
}) {
  const { t, i18n } = useTranslation();
  // Block times follow the app language (12h vs 24h etc.), not the
  // device locale, so the timeline agrees with the rest of the UI.
  const lang = i18n.language;
  const timeFormatter = useMemo(() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }), [lang]);
  const { startHour, endHour } = timelineHourRange(bookings, availabilityHours);
  const blocks = layoutDayTimeline(bookings);
  const totalMinutes = (endHour - startHour) * 60;
  const gridHeight = totalMinutes * PX_PER_MINUTE;
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNow = isToday && nowMinutes >= startHour * 60 && nowMinutes <= endHour * 60;
  const nowTop = (nowMinutes - startHour * 60) * PX_PER_MINUTE;

  return (
    <View style={styles.root}>
      <View style={[styles.grid, { height: gridHeight }]}>
        <View style={styles.hourColumn}>
          {hours.map((hour) => (
            <Text key={hour} style={[styles.hourLabel, { top: (hour - startHour) * 60 * PX_PER_MINUTE - 6 }]}>
              {String(hour).padStart(2, '0')}:00
            </Text>
          ))}
        </View>
        <View style={styles.bookingsArea}>
          {hours.map((hour) => (
            <View key={hour} style={[styles.hourLine, { top: (hour - startHour) * 60 * PX_PER_MINUTE }]} />
          ))}
          {/* Blocks live in a layer inset 8px from the hour lines
              (prototype: lines at left 44, blocks at left 52). */}
          <View style={styles.blockLayer} pointerEvents="box-none">
            {blocks.map((block) => {
              const state = calendarStateOf(block.booking.state, block.booking.ends_at, now, aiBlocked);
              const isAwaiting = state === 'awaiting';
              const widthPct = 100 / block.columnCount;
              return (
                <Pressable
                  key={block.booking.booking_id}
                  testID={`booking-${block.booking.booking_id}`}
                  accessibilityLabel={state}
                  onPress={() => onPressBooking(block.booking.booking_id)}
                  style={[
                    styles.block,
                    blockStyle(state),
                    {
                      top: (block.startMinutes - startHour * 60) * PX_PER_MINUTE,
                      height: Math.max(Math.round(block.durationMinutes * PX_PER_MINUTE) - BLOCK_GAP, MIN_BLOCK_HEIGHT),
                      left: `${block.column * widthPct}%`,
                      width: `${widthPct}%`,
                    },
                  ]}
                >
                  <View style={styles.blockTimeRow}>
                    {isAwaiting && (
                      <PulseGlow duration={1600}>
                        <View style={styles.pulseDot} />
                      </PulseGlow>
                    )}
                    <Text style={styles.blockTime}>{timeFormatter.format(new Date(block.booking.starts_at))}</Text>
                  </View>
                  <Text style={styles.blockName} numberOfLines={1}>
                    {block.booking.customer_name ?? t('app_unknown_customer')}
                  </Text>
                  <Text style={styles.blockService} numberOfLines={1}>
                    {block.booking.service_name ?? t('app_unknown_service')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {showNow && (
            <View testID="now-line" style={[styles.nowLine, { top: nowTop }]}>
              <View style={styles.nowDot} />
              <View style={styles.nowBar} />
              <Text style={styles.nowLabel}>{t('now_label')}</Text>
            </View>
          )}
        </View>
      </View>
      {bookings.length === 0 && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>{t('app_cal_empty_day')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingBottom: 8,
  },
  grid: {
    flexDirection: 'row',
    marginHorizontal: 16,
  },
  hourColumn: {
    width: HOUR_LABEL_WIDTH,
  },
  hourLabel: {
    position: 'absolute',
    left: 0,
    width: 38,
    textAlign: 'right',
    fontSize: 10.5,
    fontFamily: fonts.body,
    color: colors.t3,
  },
  bookingsArea: {
    flex: 1,
    position: 'relative',
  },
  hourLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.line,
  },
  blockLayer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: BLOCK_INSET,
    right: 0,
  },
  block: {
    position: 'absolute',
    borderRadius: radius.md,
    paddingVertical: 5,
    paddingHorizontal: 9,
    overflow: 'hidden',
  },
  blockTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  pulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.amber,
  },
  blockTime: {
    fontSize: 10.5,
    fontFamily: fonts.bodySemibold,
    color: colors.t2,
  },
  blockName: {
    fontSize: 12.5,
    fontFamily: fonts.bodySemibold,
    letterSpacing: 0.1,
    color: colors.tx,
    marginTop: 1,
  },
  blockService: {
    fontSize: 10.5,
    fontFamily: fonts.body,
    color: colors.t3,
  },
  nowLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nowDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: colors.danger,
    marginLeft: -3,
  },
  nowBar: {
    flex: 1,
    height: 1.5,
    backgroundColor: colors.danger,
    opacity: 0.7,
  },
  nowLabel: {
    position: 'absolute',
    right: 2,
    top: -15,
    fontSize: 9,
    fontFamily: fonts.bodyBold,
    letterSpacing: em(9, 0.08),
    textTransform: 'uppercase',
    color: colors.danger,
  },
  emptyState: {
    padding: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13.5,
    fontFamily: fonts.body,
    color: colors.t3,
  },
});
