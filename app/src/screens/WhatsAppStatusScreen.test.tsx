import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { fetchWaSessionStatus, requestWaSessionLink } from '../api/waSession';
import { useApiClient } from '../api/useApiClient';
import { WhatsAppStatusScreen } from './WhatsAppStatusScreen';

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

function renderWhatsAppStatus() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <WhatsAppStatusScreen />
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
      pairing_code: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Not linked yet')).toBeTruthy());
    expect(screen.getByText('Link WhatsApp')).toBeTruthy();
  });

  it('shows the linked status and phone number, with no link button', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null,
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Linked')).toBeTruthy());
    expect(screen.getByText('+33600000001')).toBeTruthy();
    expect(screen.queryByText('Re-link WhatsApp')).toBeNull();
  });

  it('shows a disconnected status with a Re-link WhatsApp button', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
      qr_code: null,
      pairing_code: null,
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
      pairing_code: null,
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
      pairing_code: null,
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
      pairing_code: 'ABCD1234',
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Enter this code in WhatsApp')).toBeTruthy());
    expect(screen.getByText('ABCD1234')).toBeTruthy();
    expect(screen.queryByText('Waiting for a code...')).toBeNull();
  });

  it('prefers the pairing code over the QR code when both happen to be present', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: 'connecting',
      last_seen_at: null,
      qr_code: 'raw-qr-string',
      pairing_code: 'ABCD1234',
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
      pairing_code: null,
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
      pairing_code: null,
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

  it('shows an error when starting the link flow fails', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: null,
      status: null,
      last_seen_at: null,
      qr_code: null,
      pairing_code: null,
    });
    (requestWaSessionLink as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Link WhatsApp')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Link WhatsApp'));
    });

    await waitFor(() => expect(screen.getByText('Could not start linking. Try again.')).toBeTruthy());
  });
});
