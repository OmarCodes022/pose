import type { JSX } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { CustomerBooking } from '../api/customer';

export interface BookingHistoryListProps {
  bookings: CustomerBooking[];
}

const POSITIVE_STATES = new Set(['completed', 'confirmed']);
const NEGATIVE_STATES = new Set(['cancelled', 'cancelled_manual', 'no_show', 'expired']);

function toneFor(state: string): 'positive' | 'negative' | 'neutral' {
  if (POSITIVE_STATES.has(state)) return 'positive';
  if (NEGATIVE_STATES.has(state)) return 'negative';
  return 'neutral';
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
      <View style={styles.container}>
        <Text style={styles.emptyText}>No bookings yet.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {bookings.map((booking) => {
        const tone = toneFor(booking.state);
        return (
          <View key={booking.booking_id} style={styles.row}>
            <View style={styles.rowMain}>
              <Text style={styles.serviceName}>{booking.service_name ?? 'Unknown service'}</Text>
              <Text style={styles.dateText}>{formatStartsAt(booking.starts_at)}</Text>
            </View>
            <View style={[styles.badge, tone === 'positive' && styles.badgePositive, tone === 'negative' && styles.badgeNegative, tone === 'neutral' && styles.badgeNeutral]}>
              <Text style={[styles.badgeText, tone === 'positive' && styles.badgeTextPositive, tone === 'negative' && styles.badgeTextNegative, tone === 'neutral' && styles.badgeTextNeutral]}>
                {booking.state}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#666666',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e0e0e0',
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  serviceName: {
    fontSize: 15,
    fontWeight: '600',
  },
  dateText: {
    fontSize: 13,
    color: '#666666',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgePositive: {
    backgroundColor: 'rgba(52, 199, 89, 0.15)',
  },
  badgeNegative: {
    backgroundColor: 'rgba(255, 59, 48, 0.12)',
  },
  badgeNeutral: {
    backgroundColor: 'rgba(10, 132, 255, 0.12)',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  badgeTextPositive: {
    color: '#34c759',
  },
  badgeTextNegative: {
    color: '#FF3B30',
  },
  badgeTextNeutral: {
    color: '#0a84ff',
  },
});
