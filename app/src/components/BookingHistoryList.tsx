import type { TFunction } from 'i18next';
import type { JSX } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import type { CustomerBooking } from '../api/customer';
import '../i18n';
import { colors, em, fonts, radius } from '../theme';
import { historyBucketOf, type HistoryBucket } from '../utils/bookingDisplay';
import { ScrIn } from './anim';
import { TeardropDot } from './Glyphs';

export interface BookingHistoryListProps {
  bookings: CustomerBooking[];
  /** The CURRENT studio addressLine() (utils/address), or "" when the
   * provider has no address on file. Used for rows whose booking carries no
   * `addr` snapshot, and to decide whether a snapshot counts as PREVIOUS. */
  currentAddress: string;
}

// Ported from the posé customer sheet's past-visits list: each visit is a
// tinted row with the service name, date, a price column and a small
// uppercase status pill coloured by outcome (prototype stC/stL maps).
// Bucketing lives in utils/bookingDisplay.ts so these rows always agree
// with the stat tiles and the calendar. Copy comes from the i18n
// resources (design st_* / no_history / today keys).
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

// bucket -> its i18n label key (design st_completed / st_upcoming /
// st_noshow / st_cancelled).
const BUCKET_LABEL_KEY: Record<HistoryBucket, string> = {
  done: 'st_completed',
  upcoming: 'st_upcoming',
  noshow: 'st_noshow',
  cancelled: 'st_cancelled',
};

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Design shows the day, plus the time only for today ("Today · 15:00" vs
// "2 Jul"); both formatters follow the app language, not the device locale.
function formatStartsAt(startsAt: string, t: TFunction, shortDate: Intl.DateTimeFormat, timeOnly: Intl.DateTimeFormat): string {
  const parsed = new Date(startsAt);
  if (Number.isNaN(parsed.getTime())) return startsAt;
  if (sameDay(parsed, new Date())) return `${t('today')} · ${timeOnly.format(parsed)}`;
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

function serviceLine(booking: CustomerBooking, t: TFunction): string {
  const name = booking.service_name ?? t('app_unknown_service');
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

// The past-visit address line (ADDRESS_CHANGE.md section 7): a booking
// without its own `addr` snapshot shows the CURRENT studio address in the
// muted t2 (never had a snapshot to differ from, so never a chip); a
// booking with a snapshot shows it in t3 and gets the PREVIOUS chip, but
// only when that snapshot actually differs from where the studio is today
// - an unchanged studio should not look like it moved.
function addressRowOf(booking: CustomerBooking, currentAddress: string): { line: string; color: string; previous: boolean } {
  if (booking.addr == null) return { line: currentAddress || '—', color: colors.t2, previous: false };
  return { line: booking.addr, color: colors.t3, previous: booking.addr !== currentAddress };
}

export function BookingHistoryList({ bookings, currentAddress }: BookingHistoryListProps): JSX.Element {
  const { t, i18n } = useTranslation();
  // Row dates follow the app language, not the device locale.
  const lang = i18n.language;
  const shortDate = useMemo(() => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }), [lang]);
  const timeOnly = useMemo(() => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }), [lang]);

  if (bookings.length === 0) {
    return (
      <View>
        <Text style={{ fontSize: 13, color: colors.t3, fontStyle: 'italic', paddingVertical: 6, fontFamily: fonts.body }}>
          {t('no_history')}
        </Text>
      </View>
    );
  }

  const now = new Date();

  return (
    <View style={{ gap: 8 }}>
      {bookings.map((booking, index) => {
        const bucket = historyBucketOf(booking.state, booking.ends_at, now);
        const addr = addressRowOf(booking, currentAddress);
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
                {serviceLine(booking, t)}
              </Text>
              <Text style={{ fontSize: 12, color: colors.t3, marginTop: 1, fontFamily: fonts.body }}>
                {formatStartsAt(booking.starts_at, t, shortDate, timeOnly)}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 }}>
                <TeardropDot size={6} color={addr.color} opacity={0.75} />
                <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: 11, fontFamily: fonts.bodySemibold, color: addr.color }}>
                  {addr.line}
                </Text>
                {addr.previous && (
                  <View
                    style={{
                      flexShrink: 0,
                      paddingVertical: 1,
                      paddingHorizontal: 5,
                      borderRadius: 5,
                      backgroundColor: colors.s2,
                      borderWidth: 1,
                      borderColor: colors.line,
                    }}
                  >
                    <Text style={{ fontSize: 9.5, fontFamily: fonts.bodyBold, letterSpacing: em(9.5, 0.05), textTransform: 'uppercase', color: colors.t3 }}>
                      {t('addr_prev')}
                    </Text>
                  </View>
                )}
              </View>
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
                  {t(BUCKET_LABEL_KEY[bucket])}
                </Text>
              </View>
            </View>
          </ScrIn>
        );
      })}
    </View>
  );
}
