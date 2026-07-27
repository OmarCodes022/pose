import type { JSX } from 'react';
import { Text, View } from 'react-native';
import type { CustomerBooking } from '../api/customer';
import { colors, em, fonts, radius } from '../theme';
import { historyBucketOf, type HistoryBucket } from '../utils/bookingDisplay';
import { ScrIn } from './anim';

export interface BookingHistoryListProps {
  bookings: CustomerBooking[];
}

// Ported from the posé customer sheet's past-visits list: each visit is a
// tinted row with the service name, date, a price column and a small
// uppercase status pill coloured by outcome (prototype stC/stL maps).
// Bucketing lives in utils/bookingDisplay.ts so these rows always agree
// with the stat tiles and the calendar.
const BUCKET_COLOR: Record<HistoryBucket, string> = {
  done: colors.sage,
  upcoming: colors.amber,
  noshow: colors.danger,
  cancelled: colors.t3,
};

const BUCKET_BG: Record<HistoryBucket, string> = {
  done: colors.sageDim,
  upcoming: colors.amberDim,
  noshow: 'rgba(229,143,130,0.14)',
  cancelled: colors.s2,
};

// Design L strings: st_completed / st_upcoming / st_noshow / st_cancelled.
const BUCKET_LABEL: Record<HistoryBucket, string> = {
  done: 'Completed',
  upcoming: 'Upcoming',
  noshow: 'No-show',
  cancelled: 'Cancelled',
};

// Design shows the day, plus the time only for today ("Today · 15:00" vs
// "2 Jul"). Copy stays English to match this screen's other strings.
const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatStartsAt(startsAt: string): string {
  const parsed = new Date(startsAt);
  if (Number.isNaN(parsed.getTime())) return startsAt;
  if (sameDay(parsed, new Date())) return `Today · ${timeOnly.format(parsed)}`;
  return shortDate.format(parsed);
}

// Real duration from the booking window, rendered in the design's
// "service · 60 min" title. Null when the window is missing or degenerate.
function durationMin(startsAt: string, endsAt: string): number | null {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  return Math.round((end - start) / 60000);
}

function serviceLine(booking: CustomerBooking): string {
  const name = booking.service_name ?? 'Unknown service';
  const mins = durationMin(booking.starts_at, booking.ends_at);
  return mins == null ? name : `${name} · ${mins} min`;
}

// Price column, per the prototype's past rows: "70 €" (or a "130–160 €"
// range) for done/upcoming visits, a dash for no-shows and cancellations
// (no money changed hands) or when the API has no price.
function priceLine(booking: CustomerBooking, bucket: HistoryBucket): string {
  if (bucket === 'noshow' || bucket === 'cancelled') return '–';
  const min = booking.price_min;
  if (min == null) return '–';
  const max = booking.price_max;
  if (max != null && max !== min) return `${min}–${max} €`;
  return `${min} €`;
}

export function BookingHistoryList({ bookings }: BookingHistoryListProps): JSX.Element {
  if (bookings.length === 0) {
    return (
      <View>
        <Text style={{ fontSize: 13, color: colors.t3, fontStyle: 'italic', paddingVertical: 6, fontFamily: fonts.body }}>
          No past visits yet
        </Text>
      </View>
    );
  }

  const now = new Date();

  return (
    <View style={{ gap: 8 }}>
      {bookings.map((booking, index) => {
        const bucket = historyBucketOf(booking.state, booking.ends_at, now);
        return (
          <ScrIn
            key={booking.booking_id}
            delay={index * 45}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingVertical: 12,
              paddingHorizontal: 14,
              borderRadius: radius.cardSm,
              backgroundColor: colors.s1,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>
                {serviceLine(booking)}
              </Text>
              <Text style={{ fontSize: 12, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>
                {formatStartsAt(booking.starts_at)}
              </Text>
            </View>
            {/* Right column: price (13px/600/t2) above the status pill,
                as in the prototype's past rows. */}
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 13, fontFamily: fonts.bodySemibold, color: colors.t2 }}>
                {priceLine(booking, bucket)}
              </Text>
              <View
                style={{
                  alignSelf: 'flex-end',
                  marginTop: 3,
                  paddingVertical: 2,
                  paddingHorizontal: 7,
                  borderRadius: 6,
                  backgroundColor: BUCKET_BG[bucket],
                }}
              >
                <Text
                  accessibilityLabel={`history-${bucket}`}
                  style={{
                    fontSize: 10,
                    fontFamily: fonts.bodyBold,
                    letterSpacing: em(10, 0.03),
                    textTransform: 'uppercase',
                    color: BUCKET_COLOR[bucket],
                  }}
                >
                  {BUCKET_LABEL[bucket]}
                </Text>
              </View>
            </View>
          </ScrIn>
        );
      })}
    </View>
  );
}
