import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchWaSessionStatus, requestWaSessionLink, unlinkWaSession } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { ApiError } from '../api/client';
import type { SettingsStackParamList } from '../navigation/types';
import {
  CONNECTING_POLL_MS,
  IDLE_POLL_MS,
  PAIRING_CODE_TTL_SECONDS,
  waSessionPollInterval,
  WhatsAppStatusScreen,
} from './WhatsAppStatusScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/waSession');

let activeQueryClient: QueryClient | undefined;

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

const Stack = createNativeStackNavigator<SettingsStackParamList>();

function renderWhatsAppStatus() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="WhatsAppStatus" component={WhatsAppStatusScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('WhatsAppStatusScreen', () => {
  it('shows "Not linked yet" and a Link WhatsApp button when there is no session', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Not linked yet')).toBeTruthy());
    expect(screen.getByText('Link WhatsApp')).toBeTruthy();
  });

  it('shows the linked hero - number, "Active just now", reply-only card, Re-link device', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Linked')).toBeTruthy());
    expect(screen.getByText('+33600000001')).toBeTruthy();
    expect(screen.getByText('Active just now')).toBeTruthy();
    expect(screen.getByText(/posé only ever replies to inbound messages/)).toBeTruthy();
    // A 'linked' status can outlive the worker behind it (the silent
    // reconnect gap), so Re-link stays available even here.
    expect(screen.getByText('Re-link device')).toBeTruthy();
    // The design's demo-only "Simulate a disconnection" link is deliberately
    // not shipped (owner request).
    expect(screen.queryByText('Simulate a disconnection')).toBeNull();
  });

  it('shows a disconnected hero with an explainer and a Reconnect button', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Disconnected')).toBeTruthy());
    expect(screen.getByText('Reconnect')).toBeTruthy();
    expect(screen.getByText(/posé lost the link to your WhatsApp/)).toBeTruthy();
  });

  it('shows a banned session in the broken-link (Reconnect) hero', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'banned',
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Banned')).toBeTruthy());
    expect(screen.getByText('Reconnect')).toBeTruthy();
  });

  it('shows an error state when the request fails', async () => {
    (fetchWaSessionStatus as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Could not load the WhatsApp session status.')).toBeTruthy());
  });

  it('shows a waiting state when connecting with no code yet', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Waiting for a code...')).toBeTruthy());
  });

  it('titles the connecting view "Link with a code" and shows the number the code is for', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    // Retitled off the dead QR "Scan to link" copy...
    await waitFor(() => expect(screen.getByText('Link with a code')).toBeTruthy());
    expect(screen.queryByText('Scan to link')).toBeNull();
    // ...the pairing-code breadcrumb, not the QR one...
    expect(screen.getByText('WhatsApp → Linked devices → Link with phone number instead')).toBeTruthy();
    // ...and the number the code is for.
    expect(screen.getByText('Code for +33600000001')).toBeTruthy();
    // The header back arrow exits now - no "Save" button on this view.
    expect(screen.queryByText('Save')).toBeNull();
  });

  it('ignores qr_code entirely (QR is dead) and shows the waiting spinner instead of a QR', async () => {
    // Only a qr_code is present - the old view would render a QR. Now it is
    // ignored and the view waits for a pairing code, never a QR surface.
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'connecting',
      last_seen_at: null,
      qr_code: 'raw-qr-string',
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link with a code')).toBeTruthy());
    expect(screen.getByText('Waiting for a code...')).toBeTruthy();
    // No pairing code was produced, so no code card either.
    expect(screen.queryByText('Link with a code instead')).toBeNull();
  });

  it('renders the pairing code with the "Link with a code instead" label while connecting', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link with a code')).toBeTruthy());
    expect(screen.getByText('Link with a code instead')).toBeTruthy();
    expect(screen.getByText('ABCD1234')).toBeTruthy();
    expect(screen.queryByText('Waiting for a code...')).toBeNull();
  });

  it('renders only the pairing code, never a QR, when a qr_code is also present', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: 'raw-qr-string',
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link with a code')).toBeTruthy());
    // The typed code is the only surface; the qr_code is dropped on the floor.
    expect(screen.getByText('Link with a code instead')).toBeTruthy();
    expect(screen.getByText('ABCD1234')).toBeTruthy();
    expect(screen.queryByText('Waiting for a code...')).toBeNull();
  });

  it('cancels an in-flight pairing attempt via unlinkWaSession', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });
    (unlinkWaSession as jest.Mock).mockResolvedValue(undefined);

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Cancel')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Cancel'));
    });

    await waitFor(() => expect(unlinkWaSession).toHaveBeenCalled());
  });

  it('shows an expiry countdown alongside the pairing code', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('ABCD1234')).toBeTruthy());
    expect(screen.getByText(`Expires in ${PAIRING_CODE_TTL_SECONDS}s`)).toBeTruthy();
  });

  it('derives the countdown from the server timestamp (shows real remaining time, not a fresh TTL)', async () => {
    const createdAt = new Date(Date.now() - 30 * 1000).toISOString(); // minted 30s ago
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234',
      pairing_code_created_at: createdAt,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('ABCD1234')).toBeTruthy());
    // ~TTL-30s left (minted 30s ago), never the fresh full TTL.
    expect(screen.queryByText(`Expires in ${PAIRING_CODE_TTL_SECONDS}s`)).toBeNull();
    const expected = PAIRING_CODE_TTL_SECONDS - 30;
    expect(
      screen.getByText(new RegExp(`Expires in (${expected - 2}|${expected - 1}|${expected}|${expected + 1})s`)),
    ).toBeTruthy();
  });

  it('shows an expired code as refreshing and does NOT relaunch the worker', async () => {
    const staleCreatedAt = new Date(Date.now() - (PAIRING_CODE_TTL_SECONDS + 60) * 1000).toISOString();
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234',
      pairing_code_created_at: staleCreatedAt,
    });
    (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('ABCD1234')).toBeTruthy());
    // Shown as expired (waiting for the worker's own next code)...
    expect(screen.queryByText(`Expires in ${PAIRING_CODE_TTL_SECONDS}s`)).toBeNull();
    await waitFor(() => expect(screen.getByText('Code expired - getting a new one...')).toBeTruthy());
    // ...but it must NOT relaunch the worker - that used to kill the worker
    // holding the in-flight pairing (the "Couldn't link device" bug).
    expect(requestWaSessionLink).not.toHaveBeenCalled();
  });

  it('tapping Link WhatsApp with no phone number entered calls requestWaSessionLink with no phone number', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link WhatsApp')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalledWith(expect.anything(), undefined));
  });

  it('tapping Link WhatsApp with a phone number entered calls requestWaSessionLink with it', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link WhatsApp')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('+33600000001'), '+33600000002');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalledWith(expect.anything(), '+33600000002'));
  });

  it('shows a connection-error message when the link request throws a network error', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link WhatsApp')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() => expect(screen.getByText('Could not reach the server. Check your connection and try again.')).toBeTruthy());
  });

  it('surfaces the server error message verbatim (e.g. a link already in progress)', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockRejectedValue(
      new ApiError(429, 'A link attempt is already in progress. Wait a few seconds and try again.'),
    );

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link WhatsApp')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() =>
      expect(screen.getByText('A link attempt is already in progress. Wait a few seconds and try again.')).toBeTruthy(),
    );
  });

  it('reveals an editable, prefilled number field when Re-link device is tapped', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Re-link device')).toBeTruthy());
    // No editable field until Re-link is tapped.
    expect(screen.queryByDisplayValue('+33600000001')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Re-link device'));
    });

    // The field is revealed, prefilled with the current number, with a Link CTA.
    expect(screen.getByDisplayValue('+33600000001')).toBeTruthy();
    expect(screen.getByText('Link WhatsApp')).toBeTruthy();
    expect(screen.queryByText('Re-link device')).toBeNull();
  });

  it('re-links with a CHANGED number (the main bug: you can now edit it)', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Re-link device')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Re-link device'));
    });
    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('+33600000001'), '+33600000009');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalledWith(expect.anything(), '+33600000009'));
  });

  it('disconnects a linked session via unlinkWaSession', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (unlinkWaSession as jest.Mock).mockResolvedValue(undefined);

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Disconnect')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Disconnect'));
    });

    await waitFor(() => expect(unlinkWaSession).toHaveBeenCalled());
  });

  it('shows an editable, prefilled number field on the disconnected view', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Disconnected')).toBeTruthy());
    // The number is editable (prefilled) directly, and Reconnect is shown.
    expect(screen.getByDisplayValue('+33600000001')).toBeTruthy();
    expect(screen.getByText('Reconnect')).toBeTruthy();
  });

  it('reconnects with a CHANGED number from the disconnected view', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });
    (requestWaSessionLink as jest.Mock).mockResolvedValue({ status: 'launching' });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Reconnect')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('+33600000001'), '+33600000007');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Reconnect'));
    });

    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalledWith(expect.anything(), '+33600000007'));
  });
});

describe('waSessionPollInterval', () => {
  it('polls fast while connecting (a code can appear at any moment)', () => {
    expect(waSessionPollInterval('connecting')).toBe(CONNECTING_POLL_MS);
  });

  it('keeps a slow heartbeat in every other state instead of stopping', () => {
    // The freeze bug: polling stopped entirely outside 'connecting', so one
    // transient 'disconnected' snapshot mid-pairing left the screen dead on
    // it forever - the code minted seconds later was never fetched.
    for (const status of ['linked', 'disconnected', 'banned', null, undefined]) {
      expect(waSessionPollInterval(status)).toBe(IDLE_POLL_MS);
    }
  });
});
