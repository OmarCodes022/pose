import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Button, StyleSheet, Text, TextInput, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { ApiError } from '../api/client';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';

// WhatsApp pairing codes are short-lived. We refresh a bit under
// Baileys' own ~2.5min registration timeout so the app mints a fresh
// code (relaunching the worker cleanly, since the API stops the old
// one) before the worker gives up - rather than leaving a dead code on
// screen, which is exactly what made linking fail ("Couldn't link
// device") when a provider took too long to type it.
export const PAIRING_CODE_TTL_SECONDS = 110;
// Cap unattended auto-refreshes so a provider who walks away from the
// screen does not spawn a fresh Fargate worker every ~2 min forever;
// after this they get an explicit "get a new code" tap instead.
export const MAX_AUTO_REFRESHES = 3;

// How long to wait for a worker to boot and produce a code before
// assuming it is stuck (crashed / never launched) and offering a way
// out. A healthy worker connects and requests a code within ~20s; this
// gives generous headroom so a slow-but-working boot is not cut off,
// while a genuinely dead worker no longer traps the provider on an
// infinite spinner with no escape.
export const CONNECTING_TIMEOUT_SECONDS = 45;

const WA_SESSION_QUERY_KEY = ['wa-session'] as const;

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

// A plain-language line under the status so the provider knows what the
// state means and what to do about it, rather than a bare label.
const STATUS_HELP: Record<string, string> = {
  linked: 'Your WhatsApp is connected and receiving messages.',
  disconnected: 'Your WhatsApp session is not connected. Re-link to start receiving messages again.',
  banned: 'WhatsApp unlinked this device. Tap Re-link and enter a fresh code to reconnect.',
};

// Turns a thrown link error into something a provider can act on. Our
// API returns human-readable messages for the cases they will actually
// hit (invalid number, a link already in progress, a launch failure),
// so those are shown verbatim; auth and network failures get their own
// clear guidance.
export function friendlyLinkError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return 'Your session expired. Sign out and back in, then try again.';
    }
    return error.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}

// Shows a pairing code with a live expiry countdown. Mounted fresh
// (via a `key` on the code) per code, so its countdown always starts
// from the full TTL and needs no reset effect. On expiry it calls
// onExpire once - the parent decides whether that auto-mints a new code
// or, once the auto-refresh cap is hit, leaves a manual "Get a new
// code" button.
function PairingCodeView({
  code,
  autoRefreshExhausted,
  isLinking,
  onExpire,
  onManualRefresh,
}: {
  code: string;
  autoRefreshExhausted: boolean;
  isLinking: boolean;
  onExpire: () => void;
  onManualRefresh: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(PAIRING_CODE_TTL_SECONDS);

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const expired = secondsLeft <= 0;

  // Fire onExpire exactly once, the tick it hits zero - unless the cap is
  // already reached, in which case we wait for a manual refresh instead.
  useEffect(() => {
    if (expired && !autoRefreshExhausted) onExpire();
  }, [expired, autoRefreshExhausted, onExpire]);

  return (
    <>
      <Text style={styles.status}>Enter this code in WhatsApp</Text>
      <Text style={styles.description}>WhatsApp - Linked devices - Link with phone number</Text>
      <View style={styles.pairingCodeWrap}>
        <Text style={[styles.pairingCode, expired && styles.pairingCodeExpired]}>{code}</Text>
      </View>
      {!expired ? (
        <Text style={styles.countdown}>Expires in {secondsLeft}s</Text>
      ) : !autoRefreshExhausted || isLinking ? (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.description}>Code expired - getting a new one...</Text>
        </View>
      ) : (
        <>
          <Text style={styles.error}>This code expired.</Text>
          <Button title="Get a new code" onPress={onManualRefresh} disabled={isLinking} />
        </>
      )}
    </>
  );
}

// The gap between tapping link and the worker producing a code. A live
// WebSocket/poll normally flips this to a code within seconds, but if
// the worker crashed or was never launched, status can sit at
// 'connecting' with no code forever - so after a timeout this offers a
// "Start over" escape rather than an infinite spinner the provider
// cannot back out of.
export function ConnectingView({
  isLinking,
  onStartOver,
  timeoutMs = CONNECTING_TIMEOUT_SECONDS * 1000,
}: {
  isLinking: boolean;
  onStartOver: () => void;
  // Injectable so tests can trip the timeout with a real, tiny delay
  // instead of fighting fake timers against concurrent rendering.
  timeoutMs?: number;
}) {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [timeoutMs]);

  if (!timedOut) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.description}>Waiting for a code...</Text>
      </View>
    );
  }

  return (
    <View style={styles.center}>
      <Text style={styles.description}>This is taking longer than expected.</Text>
      <Button title="Start over" onPress={onStartOver} disabled={isLinking} />
    </View>
  );
}

export function WhatsAppStatusScreen() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [phoneNumber, setPhoneNumber] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: WA_SESSION_QUERY_KEY,
    queryFn: () => fetchWaSessionStatus(client),
    refetchInterval: (query) => (query.state.data?.status === 'connecting' ? 3000 : false),
  });

  const handleLink = useCallback(async () => {
    setIsLinking(true);
    setLinkError(null);
    try {
      await requestWaSessionLink(client, phoneNumber.trim() || undefined);
      await queryClient.invalidateQueries({ queryKey: WA_SESSION_QUERY_KEY });
    } catch (error) {
      setLinkError(friendlyLinkError(error));
    } finally {
      setIsLinking(false);
    }
  }, [client, queryClient, phoneNumber]);

  // How many times the on-screen code has auto-refreshed itself on expiry,
  // capped so an abandoned screen does not relaunch a worker forever.
  const [autoRefreshCount, setAutoRefreshCount] = useState(0);
  const onCodeExpired = useCallback(() => {
    setAutoRefreshCount((c) => c + 1);
    void handleLink();
  }, [handleLink]);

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
        <Text style={styles.status}>Could not load the WhatsApp session status.</Text>
        <Text style={styles.description}>Check your connection, then pull back and reopen this screen.</Text>
      </View>
    );
  }

  if (data.status === 'connecting') {
    return (
      <View style={styles.container}>
        {data.pairing_code ? (
          // Keyed on the code so a genuinely new code remounts the view
          // and restarts its countdown from scratch, with no reset effect.
          <PairingCodeView
            key={data.pairing_code}
            code={data.pairing_code}
            autoRefreshExhausted={autoRefreshCount >= MAX_AUTO_REFRESHES}
            isLinking={isLinking}
            onExpire={onCodeExpired}
            onManualRefresh={() => void handleLink()}
          />
        ) : data.qr_code ? (
          <>
            <Text style={styles.status}>Scan this code in WhatsApp</Text>
            <Text style={styles.description}>WhatsApp - Linked devices - Link a device</Text>
            <View style={styles.qrWrap}>
              <QRCode value={data.qr_code} size={220} />
            </View>
          </>
        ) : (
          <ConnectingView isLinking={isLinking} onStartOver={() => void handleLink()} />
        )}
      </View>
    );
  }

  // Re-linking is offered from every non-connecting state, 'linked'
  // included: a session can read 'linked' in the DB while the worker
  // behind it has silently died (the reconnect gap this button is the
  // manual escape hatch for), so gating re-link on a broken-looking
  // status would leave a provider with a dead session and no way to
  // recover from the app. 'connecting' has its own screen above and
  // never reaches here.

  const statusHelp = data.status ? STATUS_HELP[data.status] : 'Link your WhatsApp so the assistant can receive and reply to messages.';

  return (
    <View style={styles.container}>
      <Text style={styles.status}>{data.status ? (STATUS_LABEL[data.status] ?? data.status) : 'Not linked yet'}</Text>
      {statusHelp && <Text style={styles.description}>{statusHelp}</Text>}
      {data.phone_number && <Text style={styles.detail}>{data.phone_number}</Text>}
      {data.last_seen_at && <Text style={styles.detail}>Last seen {new Date(data.last_seen_at).toLocaleString()}</Text>}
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
          editable={!isLinking}
        />
        {linkError && <Text style={styles.error}>{linkError}</Text>}
        {isLinking && <Text style={styles.description}>Starting the link...</Text>}
        <Button title={data.status ? 'Re-link WhatsApp' : 'Link WhatsApp'} onPress={() => void handleLink()} disabled={isLinking} />
      </View>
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
  pairingCodeExpired: {
    color: '#BBBBBB',
    textDecorationLine: 'line-through',
  },
  countdown: {
    textAlign: 'center',
    fontSize: 14,
    color: '#666666',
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
