import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { ApiClient } from '../api/client';
import type { TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { InboxScreen } from './InboxScreen';

jest.mock('../api/useApiClient');

function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
    role: null,
    city: null,
    app_locale: 'fr',
    languages: ['fr'],
    default_language: 'fr',
    timezone: 'Europe/Paris',
    confirmation_window_min: 45,
    approval_timeout_min: 15,
    approval_timeout_behavior: 'hold',
    overbook_ratio: 2,
    quiet_hours: null,
    ai_personality: null,
    ai_globally_paused: false,
    business_address: null,
    access_info: null,
    share_address_on_confirm: false,
    address_visibility: 'private',
    ...overrides,
  };
}

let activeQueryClient: QueryClient | undefined;

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function mockClient(get: ApiClient['get']) {
  (useApiClient as jest.Mock).mockReturnValue({ get });
}

const Stack = createNativeStackNavigator<InboxStackParamList>();

function ConversationRouteProbe({ route }: NativeStackScreenProps<InboxStackParamList, 'Conversation'>) {
  return (
    <Text>
      {route.params.conversationId}/{route.params.customerName}
    </Text>
  );
}

function renderInbox() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="InboxList" component={InboxScreen} />
          <Stack.Screen name="Conversation" component={ConversationRouteProbe} />
        </Stack.Navigator>
      </NavigationContainer>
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
    expect(screen.getByTestId('ai-status-auto')).toBeTruthy();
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
    expect(screen.getByTestId('ai-status-manual')).toBeTruthy();
  });

  it('shows an empty state when there are no conversations', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: [] }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('No conversations yet.')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    mockClient(jest.fn().mockRejectedValue(new Error('network error')));

    await renderInbox();

    await waitFor(() => expect(screen.getByText(/Could not load conversations/)).toBeTruthy());
  });

  it('navigates to the conversation screen with the right params when a row is pressed', async () => {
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
    fireEvent.press(screen.getByTestId('conversation-c1'));

    await waitFor(() => expect(screen.getByText('c1/Jamal')).toBeTruthy());
  });

  it('falls back to Unknown as the customer name when navigating and the name is missing', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          {
            conversation_id: 'c2',
            customer_name: null,
            last_message_preview: null,
            last_message_at: null,
            unread_count: 0,
            ai_status: 'paused',
          },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByTestId('conversation-c2')).toBeTruthy());
    fireEvent.press(screen.getByTestId('conversation-c2'));

    await waitFor(() => expect(screen.getByText('c2/Unknown')).toBeTruthy());
  });
});

describe('InboxScreen - AI pill', () => {
  function mockClientWithTenant(
    settings: TenantSettings,
    conversations: unknown[] = [],
    patch: jest.Mock = jest.fn().mockResolvedValue(settings),
  ) {
    const get = jest.fn((path: string) => {
      if (path === '/tenant') return Promise.resolve(settings);
      if (path === '/conversations') return Promise.resolve({ conversations });
      return Promise.resolve({ status: 'connected' });
    });
    (useApiClient as jest.Mock).mockReturnValue({ get, post: jest.fn(), patch, delete: jest.fn() });
    return { get, patch };
  }

  it('shows the "AI on" pill when not globally paused', async () => {
    mockClientWithTenant(tenantSettings({ ai_globally_paused: false }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('AI on')).toBeTruthy());
  });

  it('shows the "AI paused" pill and the resume notice when globally paused', async () => {
    mockClientWithTenant(tenantSettings({ ai_globally_paused: true }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('AI paused')).toBeTruthy());
    expect(screen.getByText('You are answering every chat yourself')).toBeTruthy();
  });

  it('tapping the pill calls updateTenantSettings with the new value', async () => {
    const { patch } = mockClientWithTenant(tenantSettings({ ai_globally_paused: false }));

    await renderInbox();

    // Wait for the tenant to actually load (its business name appears in the
    // eyebrow) — until then the pill is disabled and toggleAi no-ops.
    await waitFor(() => expect(screen.getByText('Chez Test')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByTestId('global-ai-kill-switch'));
    });

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/tenant', { ai_globally_paused: true }));
  });
});

describe('InboxScreen - search, approval, FAB', () => {
  const rows = [
    { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: 'dispo demain ?', last_message_at: null, unread_count: 2, ai_status: 'paused' },
    { conversation_id: 'c2', customer_name: 'Sofia M.', last_message_preview: 'merci', last_message_at: null, unread_count: 0, ai_status: 'auto' },
  ];

  it('renders an Approve pill and the approval banner for conversations awaiting the owner', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByText('1 awaiting your approval')).toBeTruthy();
  });

  it('filters the list by the search query', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Sofia M.')).toBeTruthy());
    fireEvent.changeText(screen.getByPlaceholderText('Search conversations'), 'jamal');

    await waitFor(() => expect(screen.queryByText('Sofia M.')).toBeNull());
    expect(screen.getByText('Jamal B.')).toBeTruthy();
  });

  it('shows a no-matches message when the search finds nothing', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    fireEvent.changeText(screen.getByPlaceholderText('Search conversations'), 'zzz');

    await waitFor(() => expect(screen.getByText('No matches')).toBeTruthy());
  });

  it('renders the compose FAB', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: [] }));

    await renderInbox();

    await waitFor(() => expect(screen.getByTestId('inbox-new-chat')).toBeTruthy());
  });
});

describe('InboxScreen - media last-message labels', () => {
  it('labels a non-text last message by its kind when the summary includes last_message_kind', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Photo', last_message_preview: null, last_message_kind: 'image', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c2', customer_name: 'Voice', last_message_preview: null, last_message_kind: 'audio', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c3', customer_name: 'Doc', last_message_preview: null, last_message_kind: 'document', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c4', customer_name: 'Loc', last_message_preview: null, last_message_kind: 'location', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('📷 Photo')).toBeTruthy());
    expect(screen.getByText('🎤 Voice note')).toBeTruthy();
    expect(screen.getByText('📄 Document')).toBeTruthy();
    expect(screen.getByText('📍 Location')).toBeTruthy();
  });

  it('prefers a real text caption over the kind label', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Jamal', last_message_preview: 'voici la photo', last_message_kind: 'image', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('voici la photo')).toBeTruthy());
    expect(screen.queryByText('📷 Photo')).toBeNull();
  });

  it('falls back to a generic attachment label when the preview is empty and no kind is provided', async () => {
    // The backend /conversations summary does not yet return last_message_kind,
    // so a media last message arrives with a null preview and no kind.
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Jamal', last_message_preview: null, last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal')).toBeTruthy());
    expect(screen.getByText('📎 Attachment')).toBeTruthy();
  });
});
