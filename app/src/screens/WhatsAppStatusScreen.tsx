import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, TextInput, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';

// SPEC.md section 10.5 + section 15 Phase 4 (revisited): real session
// status, and a real link/re-link flow - launches a per-tenant worker
// (POST /wa-session/link) and shows whichever code it generates.
// Entering a phone number switches to WhatsApp's "link with phone
// number" flow (a typed pairing code) instead of a QR - QR linking
// needs a second screen to display the code while the phone's
// WhatsApp scans it, which does not work when the provider only has
// the one phone the app itself is running on. Polls while connecting
// so the screen catches the moment a scan/entry completes even
// without a live WebSocket update; qr_code_ready/pairing_code_ready
// (liveEvents.ts) cover the same transition instantly when the socket
// is connected.
const STATUS_LABEL: Record<string, string> = {
  linked: 'Linked',
  connecting: 'Connecting...',
  disconnected: 'Disconnected',
  banned: 'Banned',
};

export function WhatsAppStatusScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const queryKey = ['wa-session'];
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.status === 'connecting' ? 3000 : false),
  });

  async function handleLink() {
    setIsLinking(true);
    setLinkError(false);
    try {
      await requestWaSessionLink(client, phoneNumber.trim() || undefined);
      await queryClient.invalidateQueries({ queryKey });
    } catch {
      setLinkError(true);
    } finally {
      setIsLinking(false);
    }
  }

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

  if (data.status === 'connecting') {
    return (
      <View style={styles.container}>
        {data.pairing_code ? (
          <>
            <Text style={styles.status}>Enter this code in WhatsApp</Text>
            <Text style={styles.description}>WhatsApp - Linked devices - Link with phone number</Text>
            <View style={styles.pairingCodeWrap}>
              <Text style={styles.pairingCode}>{data.pairing_code}</Text>
            </View>
          </>
        ) : data.qr_code ? (
          <>
            <Text style={styles.status}>Scan this code in WhatsApp</Text>
            <Text style={styles.description}>WhatsApp - Linked devices - Link a device</Text>
            <View style={styles.qrWrap}>
              <QRCode value={data.qr_code} size={220} />
            </View>
          </>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator />
            <Text style={styles.description}>Waiting for a code...</Text>
          </View>
        )}
      </View>
    );
  }

  const canLink = !data.status || data.status === 'disconnected' || data.status === 'banned';

  return (
    <View style={styles.container}>
      <Text style={styles.status}>{data.status ? (STATUS_LABEL[data.status] ?? data.status) : 'Not linked yet'}</Text>
      {data.phone_number && <Text style={styles.detail}>{data.phone_number}</Text>}
      {data.last_seen_at && <Text style={styles.detail}>Last seen {new Date(data.last_seen_at).toLocaleString()}</Text>}
      {canLink && (
        <View style={styles.linkRow}>
          <Text style={styles.description}>
            Enter your WhatsApp number to link with a code, or leave blank to scan a QR code on another screen.
          </Text>
          <TextInput
            style={styles.phoneInput}
            placeholder="+33600000001"
            keyboardType="phone-pad"
            value={phoneNumber}
            onChangeText={setPhoneNumber}
            autoCapitalize="none"
          />
          {linkError && <Text style={styles.error}>Could not start linking. Try again.</Text>}
          <Button title={data.status ? 'Re-link WhatsApp' : 'Link WhatsApp'} onPress={() => void handleLink()} disabled={isLinking} />
        </View>
      )}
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
    gap: 8,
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
  qrWrap: {
    alignItems: 'center',
    padding: 16,
  },
  pairingCodeWrap: {
    alignItems: 'center',
    padding: 16,
  },
  pairingCode: {
    fontSize: 36,
    fontWeight: '700',
    letterSpacing: 4,
  },
  phoneInput: {
    borderWidth: 1,
    borderColor: '#CCCCCC',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
  },
  linkRow: {
    marginTop: 8,
    gap: 8,
  },
  error: {
    fontSize: 14,
    color: '#FF3B30',
  },
});
