import type { JSX } from 'react';
import { Text, View } from 'react-native';
import type { CustomerBooking } from '../api/customer';
import { colors, fonts } from '../theme';
import { ScrIn } from './anim';

export interface BookingHistoryListProps {
  bookings: CustomerBooking[];
}

// Ported from the posé customer sheet's past-visits list: each visit is a
// tinted row with the service name, date, and a small uppercase status
// pill coloured by outcome (done/upcoming/no-show/cancelled).
type Tone = 'done' | 'upcoming' | 'noshow' | 'cancelled';

const TONE_COLOR: Record<Tone, string> = {
  done: colors.sage,
  upcoming: colors.amber,
  noshow: colors.danger,
  cancelled: colors.t3,
};

const TONE_BG: Record<Tone, string> = {
  done: colors.sageDim,
  upcoming: colors.amberDim,
  noshow: 'rgba(229,143,130,0.14)',
  cancelled: colors.s2,
};

// Real booking states from services/api mapped to the design's four
// outcome buckets and its English labels.
const STATE_PRESENTATION: Record<string, { label: string; tone: Tone }> = {
  completed: { label: 'Completed', tone: 'done' },
  confirmed: { label: 'Upcoming', tone: 'upcoming' },
  tentative: { label: 'Upcoming', tone: 'upcoming' },
  upcoming: { label: 'Upcoming', tone: 'upcoming' },
  no_show: { label: 'No-show', tone: 'noshow' },
  expired: { label: 'Expired', tone: 'noshow' },
  cancelled: { label: 'Cancelled', tone: 'cancelled' },
  cancelled_manual: { label: 'Cancelled', tone: 'cancelled' },
};

function titleCase(state: string): string {
  return state
    .split('_')
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

function presentationFor(state: string): { label: string; tone: Tone } {
  return STATE_PRESENTATION[state] ?? { label: titleCase(state), tone: 'cancelled' };
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatStartsAt(startsAt: string): string {
  const parsed = new Date(startsAt);
  if (Number.isNaN(parsed.getTime())) return startsAt;
  return dateFormatter.format(parsed);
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

  return (
    <View style={{ gap: 8 }}>
      {bookings.map((booking, index) => {
        const { label, tone } = presentationFor(booking.state);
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
              borderRadius: 13,
              backgroundColor: colors.s1,
              borderWidth: 1,
              borderColor: colors.line,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14, fontFamily: fonts.bodySemibold, color: colors.tx }}>
                {booking.service_name ?? 'Unknown service'}
              </Text>
              <Text style={{ fontSize: 12, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>
                {formatStartsAt(booking.starts_at)}
              </Text>
            </View>
            {/* Right column mirrors the design (price above, status pill below).
                CustomerBooking carries no price yet, so only the pill renders;
                the layout leaves room for price when the API exposes it. */}
            <View style={{ alignItems: 'flex-end' }}>
              <View
                style={{
                  alignSelf: 'flex-end',
                  paddingVertical: 2,
                  paddingHorizontal: 7,
                  borderRadius: 6,
                  backgroundColor: TONE_BG[tone],
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontFamily: fonts.bodyBold,
                    letterSpacing: 0.3,
                    textTransform: 'uppercase',
                    color: TONE_COLOR[tone],
                  }}
                >
                  {label}
                </Text>
              </View>
            </View>
          </ScrIn>
        );
      })}
    </View>
  );
}
