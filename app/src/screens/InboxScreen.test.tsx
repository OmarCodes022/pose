import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import type { ApiClient } from '../api/client';
import { useApiClient } from '../api/useApiClient';
import { InboxScreen } from './InboxScreen';

jest.mock('../api/useApiClient');

let activeQueryClient: QueryClient | undefined;

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function mockClient(get: ApiClient['get']) {
  (useApiClient as jest.Mock).mockReturnValue({ get });
}

function renderInbox() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <InboxScreen />
    </QueryClientProvider>,
  );
}

describe('InboxScreen', () => {
  it('renders the conversation list with unread badge and status icon', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          {
            conversation_id: 'c1',
            customer_name: 'Jamal',
            last_message_preview: 'dispo demain ?',
            last_message_at: '2026-01-01T10:00:00Z',
            unread_count: 2,
            ai_status: 'auto',
          },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    expect(screen.getByText('dispo demain ?')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('🤖')).toBeTruthy();
  });

  it('does not render an unread badge when unread_count is zero', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          {
            conversation_id: 'c1',
            customer_name: 'Aicha',
            last_message_preview: null,
            last_message_at: null,
            unread_count: 0,
            ai_status: 'manual',
          },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Aicha')).toBeTruthy());
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByText('👤')).toBeTruthy();
  });

  it('shows an empty state when there are no conversations', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: [] }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('No conversations yet.')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    mockClient(jest.fn().mockRejectedValue(new Error('network error')));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Could not load conversations.')).toBeTruthy());
  });
});
