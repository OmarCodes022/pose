import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { fetchWaSessionStatus } from '../api/waSession';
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
  it('shows "Not linked yet" when there is no session', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({ phone_number: null, status: null, last_seen_at: null });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Not linked yet')).toBeTruthy());
  });

  it('shows the linked status and phone number', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'linked',
      last_seen_at: '2026-01-01T10:00:00Z',
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Linked')).toBeTruthy());
    expect(screen.getByText('+33600000001')).toBeTruthy();
  });

  it('shows a disconnected status', async () => {
    (fetchWaSessionStatus as jest.Mock).mockResolvedValue({
      phone_number: '+33600000001',
      status: 'disconnected',
      last_seen_at: '2026-01-01T10:00:00Z',
    });

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Disconnected')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    (fetchWaSessionStatus as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderWhatsAppStatus();

    await waitFor(() => expect(screen.getByText('Could not load the WhatsApp session status.')).toBeTruthy());
  });
});
