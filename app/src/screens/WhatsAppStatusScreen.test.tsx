import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { ApiError } from '../api/client';
import type { SettingsStackParamList } from '../navigation/types';
import { PAIRING_CODE_TTL_SECONDS, WhatsAppStatusScreen } from './WhatsAppStatusScreen';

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

  it('shows the linked status and phone number, and still offers Re-link WhatsApp', async () => {
    // A 'linked' status can outlive the worker behind it (the silent
    // reconnect gap), so re-link stays available even here - it is the
    // provider's only in-app way back from a dead-but-linked session.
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
    expect(screen.getByText('Re-link WhatsApp')).toBeTruthy();
  });

  it('shows a disconnected status with a Re-link WhatsApp button', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Disconnected')).toBeTruthy());
    expect(screen.getByText('Re-link WhatsApp')).toBeTruthy();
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

  it('renders the QR code once one is available while connecting', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: 'raw-qr-string',
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Scan this code in WhatsApp')).toBeTruthy());
    expect(screen.queryByText('Waiting for a code...')).toBeNull();
  });

  it('renders the pairing code as text once one is available while connecting', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: null,
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Enter this code in WhatsApp')).toBeTruthy());
    expect(screen.getByText('ABCD1234')).toBeTruthy();
    expect(screen.queryByText('Waiting for a code...')).toBeNull();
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
    // ~80s left (110 - 30), never the fresh full TTL.
    expect(screen.queryByText(`Expires in ${PAIRING_CODE_TTL_SECONDS}s`)).toBeNull();
    expect(screen.getByText(/Expires in (7[5-9]|8[0-1])s/)).toBeTruthy();
  });

  it('treats an already-old code as expired and auto-mints a fresh one', async () => {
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
    // Not shown as fresh, and the stale code triggers an automatic re-mint
    // (for the remembered number) rather than sitting on a dead code.
    expect(screen.queryByText(`Expires in ${PAIRING_CODE_TTL_SECONDS}s`)).toBeNull();
    await waitFor(() => expect(requestWaSessionLink).toHaveBeenCalledWith(expect.anything(), '+33600000001'));
  });

  it('prefers the pairing code over the QR code when both happen to be present', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: 'raw-qr-string',
      pairing_code: 'ABCD1234', pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Enter this code in WhatsApp')).toBeTruthy());
    expect(screen.queryByText('Scan this code in WhatsApp')).toBeNull();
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

  it('shows a plain-language help line under a banned status', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'banned',
      last_seen_at: null,
      qr_code: null,
      pairing_code: null, pairing_code_created_at: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Banned')).toBeTruthy());
    expect(screen.getByText('WhatsApp unlinked this device. Tap Re-link and enter a fresh code to reconnect.')).toBeTruthy();
  });
});
