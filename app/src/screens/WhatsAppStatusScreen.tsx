import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fetchWaSessionStatus } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';

// SPEC.md section 10.5: WhatsApp link/re-link (QR), session status.
// This is a read-only view of the real session - re-linking requires
// launching a new per-tenant worker and streaming back a QR code,
// which is section 15 Phase 4's provisioning work, not built here.
const STATUS_LABEL: Record<string, string> = {
  linked: 'Linked',
  connecting: 'Connecting...',
  disconnected: 'Disconnected',
  banned: 'Banned',
};

export function WhatsAppStatusScreen() {
  const client = useApiClient();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-session'],
    queryFn: () => fetchWaSessionStatus(client),
  });

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (isError || !data) {
    return (
      <View style={styles.center}>
        <Text>Could not load the WhatsApp session status.</Text>
      </View>
    );
  }

  if (!data.status) {
    return (
      <View style={styles.container}>
        <Text style={styles.status}>Not linked yet</Text>
        <Text style={styles.description}>
          Linking a WhatsApp number is not available in this build yet - it requires launching a dedicated session for
          your business first.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.status}>{STATUS_LABEL[data.status] ?? data.status}</Text>
      {data.phone_number && <Text style={styles.detail}>{data.phone_number}</Text>}
      {data.last_seen_at && <Text style={styles.detail}>Last seen {new Date(data.last_seen_at).toLocaleString()}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 8,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  status: {
    fontSize: 18,
    fontWeight: '600',
  },
  detail: {
    fontSize: 14,
    color: '#666666',
  },
  description: {
    fontSize: 14,
    color: '#666666',
  },
});
