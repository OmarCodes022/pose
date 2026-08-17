import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { ApiClient } from '../api/client';
import type { TenantSettings } from '../api/tenant';
import { useApiClient } from '../api/useApiClient';
import i18n from '../i18n';
import type { InboxStackParamList } from '../navigation/types';
import { InboxScreen } from './InboxScreen';

jest.mock('../api/useApiClient');

function tenantSettings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    business_name: 'Chez Test',
    owner_name: null,
    role: null,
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
    // A real address by default: a blank street/city (with the services
    // query answered) trips the blocked-AI gate, which its own tests opt into.
    addr_street: '12 rue des Lilas',
    addr_city: 'Paris',
    addr_zip: '75011',
    addr_access_txt: null,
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

// Routes the queries the screen always runs (tenant / services / wa-session)
// to healthy, non-blocked defaults and hands everything else (i.e.
// /conversations) to the per-test `get`. Tests for the blocked-AI gate build
// their own client instead.
function mockClient(get: ApiClient['get'], patch: jest.Mock = jest.fn().mockResolvedValue({})) {
  const routed = jest.fn((path: string) => {
    if (path === '/tenant') return Promise.resolve(tenantSettings());
    if (path === '/services') return Promise.resolve({ services: [{ service_id: 's1' }] });
    if (path === '/wa-session') return Promise.resolve({ status: 'connected' });
    return (get as jest.Mock)(path);
  });
  (useApiClient as jest.Mock).mockReturnValue({ get: routed, post: jest.fn(), patch, delete: jest.fn() });
  return { get: routed, patch };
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

    await waitFor(() => expect(screen.getByText('Try again')).toBeTruthy());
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
      if (path === '/services') return Promise.resolve({ services: [{ service_id: 's1' }] });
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
          { conversation_id: 'c1', customer_name: 'Alice', last_message_preview: null, last_message_kind: 'image', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c2', customer_name: 'Voice', last_message_preview: null, last_message_kind: 'audio', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c3', customer_name: 'Doc', last_message_preview: null, last_message_kind: 'document', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c4', customer_name: 'Loc', last_message_preview: null, last_message_kind: 'location', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Photo')).toBeTruthy());
    expect(screen.getByText('Voice note')).toBeTruthy();
    expect(screen.getByText('Document')).toBeTruthy();
    expect(screen.getByText('Location')).toBeTruthy();
  });

  it('shows a voice-note length and a document filename on the list', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Voice', last_message_preview: null, last_message_kind: 'audio', last_message_duration_sec: 7, last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c2', customer_name: 'Doc', last_message_preview: null, last_message_kind: 'document', last_message_filename: 'devis.pdf', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('0:07')).toBeTruthy());
    expect(screen.getByText('devis.pdf')).toBeTruthy();
    // The generic kind labels are replaced by the richer previews.
    expect(screen.queryByText('Voice note')).toBeNull();
    expect(screen.queryByText('Document')).toBeNull();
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
    expect(screen.queryByText('Photo')).toBeNull();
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
    expect(screen.getByText('Attachment')).toBeTruthy();
  });
});

describe('InboxScreen - delivery ticks', () => {
  it('renders sage read ticks for an outgoing last message, and none for an incoming one', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Read', last_message_preview: 'a bientot', last_message_from_me: true, last_message_status: 'read', last_message_at: null, unread_count: 0, ai_status: 'auto' },
          { conversation_id: 'c2', customer_name: 'Inbound', last_message_preview: 'bonjour', last_message_from_me: false, last_message_status: 'read', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByTestId('seen-ticks-c1')).toBeTruthy());
    expect(screen.getByTestId('seen-ticks-c1')).toHaveStyle({ color: '#A8C6A0' });
    // No ticks on an inbound last message.
    expect(screen.queryByTestId('seen-ticks-c2')).toBeNull();
  });
});

describe('InboxScreen - swipe actions, flags, undo toast', () => {
  const rows = [
    { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: 'dispo demain ?', last_message_at: null, unread_count: 2, ai_status: 'auto' },
    { conversation_id: 'c2', customer_name: 'Sofia M.', last_message_preview: 'merci', last_message_at: null, unread_count: 0, ai_status: 'auto' },
  ];

  it('reveals Pin / Mute / Unread / Archive actions with the design snap widths', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    // 70 + 70 + 70 + 74 = the open snap offset.
    expect(screen.getByTestId('swipe-row-c1').props.snapToOffsets).toEqual([0, 284]);
    within(screen.getByTestId('swipe-pin-c1')).getByText('Pin');
    within(screen.getByTestId('swipe-mute-c1')).getByText('Mute');
    // c1 has unreads so its mark action reads Read; the read row reads Unread.
    within(screen.getByTestId('swipe-mark-c1')).getByText('Read');
    within(screen.getByTestId('swipe-mark-c2')).getByText('Unread');
    within(screen.getByTestId('swipe-archive-c1')).getByText('Archive');
  });

  it('pins a row optimistically and sorts pinned rows to the top', async () => {
    const { patch } = mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Sofia M.')).toBeTruthy());
    fireEvent.press(screen.getByTestId('swipe-pin-c2'));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/conversations/c2', { pinned: true }));
    await waitFor(() => expect(screen.getByTestId('pin-marker-c2')).toBeTruthy());
    const order = screen.getAllByTestId(/^conversation-c/);
    expect(order[0].props.testID).toBe('conversation-c2');
    within(screen.getByTestId('swipe-pin-c2')).getByText('Unpin');
  });

  it('rolls the pin back when the backend rejects the PATCH', async () => {
    let rejectPatch!: (e: Error) => void;
    const patch = jest.fn(() => new Promise((_resolve, reject) => { rejectPatch = reject; }));
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }), patch as jest.Mock);

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    fireEvent.press(screen.getByTestId('swipe-pin-c1'));
    await waitFor(() => expect(screen.getByTestId('pin-marker-c1')).toBeTruthy());

    await act(async () => {
      rejectPatch(new Error('not deployed yet'));
    });

    await waitFor(() => expect(screen.queryByTestId('pin-marker-c1')).toBeNull());
  });

  it('mutes a row: PATCH, mute marker, unread badge greyed to s2', async () => {
    const { patch } = mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    expect(screen.getByTestId('unread-badge-c1')).toHaveStyle({ backgroundColor: '#A8C6A0' });
    fireEvent.press(screen.getByTestId('swipe-mute-c1'));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/conversations/c1', { muted: true }));
    await waitFor(() => expect(screen.getByTestId('mute-marker-c1')).toBeTruthy());
    expect(screen.getByTestId('unread-badge-c1')).toHaveStyle({ backgroundColor: '#2C2820' });
  });

  it('mark-as-read genuinely clears an unread row and flips the action label', async () => {
    const { patch } = mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('2')).toBeTruthy());
    fireEvent.press(screen.getByTestId('swipe-mark-c1'));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/conversations/c1', { unread_marked: false }));
    await waitFor(() => expect(screen.queryByTestId('unread-badge-c1')).toBeNull());
    expect(screen.queryByText('2')).toBeNull();
    within(screen.getByTestId('swipe-mark-c1')).getByText('Unread');
  });

  it('mark-as-unread shows the sage dot on a row with no unread count', async () => {
    const { patch } = mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Sofia M.')).toBeTruthy());
    fireEvent.press(screen.getByTestId('swipe-mark-c2'));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/conversations/c2', { unread_marked: true }));
    await waitFor(() => expect(screen.getByTestId('unread-dot-c2')).toBeTruthy());
    within(screen.getByTestId('swipe-mark-c2')).getByText('Read');
  });

  it('archive removes the row with an Undo toast, and Undo restores it', async () => {
    const { patch } = mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    fireEvent.press(screen.getByTestId('swipe-archive-c1'));

    await waitFor(() => expect(screen.queryByTestId('conversation-c1')).toBeNull());
    expect(patch).toHaveBeenCalledWith('/conversations/c1', { archived: true });
    expect(screen.getByText('Conversation archived')).toBeTruthy();

    fireEvent.press(screen.getByText('Undo'));

    await waitFor(() => expect(screen.getByTestId('conversation-c1')).toBeTruthy());
    expect(patch).toHaveBeenCalledWith('/conversations/c1', { archived: false });
    expect(screen.queryByText('Conversation archived')).toBeNull();
  });

  it('shows the Archived chip only when something is archived, and filters by it', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: [rows[0], { ...rows[1], archived: true }] }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    // Archived rows have left the default list.
    expect(screen.queryByTestId('conversation-c2')).toBeNull();

    fireEvent.press(screen.getByText('Archived · 1'));

    await waitFor(() => expect(screen.getByTestId('conversation-c2')).toBeTruthy());
    expect(screen.queryByTestId('conversation-c1')).toBeNull();
    within(screen.getByTestId('swipe-archive-c2')).getByText('Unarchive');
  });

  it('has no Archived chip when nothing is archived', async () => {
    mockClient(jest.fn().mockResolvedValue({ conversations: rows }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    expect(screen.queryByText(/^Archived/)).toBeNull();
  });
});

describe('InboxScreen - search hides the notices', () => {
  it('hides the paused notice, approval card and chips while a query is active', async () => {
    const get = jest.fn((path: string) => {
      if (path === '/tenant') return Promise.resolve(tenantSettings({ ai_globally_paused: true }));
      if (path === '/services') return Promise.resolve({ services: [{ service_id: 's1' }] });
      if (path === '/conversations')
        return Promise.resolve({
          conversations: [
            { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: 'ok', last_message_at: null, unread_count: 0, ai_status: 'paused' },
          ],
        });
      return Promise.resolve({ status: 'connected' });
    });
    (useApiClient as jest.Mock).mockReturnValue({ get, post: jest.fn(), patch: jest.fn(), delete: jest.fn() });

    await renderInbox();

    await waitFor(() => expect(screen.getByTestId('ai-paused-notice')).toBeTruthy());
    expect(screen.getByTestId('approval-banner')).toBeTruthy();
    expect(screen.getByText('All')).toBeTruthy();

    fireEvent.changeText(screen.getByPlaceholderText('Search conversations'), 'jam');

    await waitFor(() => expect(screen.queryByText('All')).toBeNull());
    expect(screen.queryByTestId('ai-paused-notice')).toBeNull();
    expect(screen.queryByTestId('approval-banner')).toBeNull();
    // The row itself still matches the query.
    expect(screen.getByText('Jamal B.')).toBeTruthy();
  });
});

describe('InboxScreen - blocked AI gate', () => {
  // `address` doubles as both addr_street and addr_city: null trips the
  // gate (either half blank is enough - useAiBlocked requires both), a
  // string satisfies it.
  function mockBlockedClient({ services, address }: { services: unknown[]; address: string | null }) {
    const get = jest.fn((path: string) => {
      if (path === '/tenant') return Promise.resolve(tenantSettings({ addr_street: address, addr_city: address }));
      if (path === '/services') return Promise.resolve({ services });
      if (path === '/conversations')
        return Promise.resolve({
          conversations: [
            { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: 'ok', last_message_at: null, unread_count: 0, ai_status: 'paused' },
          ],
        });
      return Promise.resolve({ status: 'connected' });
    });
    (useApiClient as jest.Mock).mockReturnValue({ get, post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
  }

  it('with no services: unavailable pill, danger banner naming the gap, approvals quiet', async () => {
    mockBlockedClient({ services: [], address: '12 rue des Lilas, 75011 Paris' });

    await renderInbox();

    await waitFor(() => expect(screen.getByText('AI unavailable')).toBeTruthy());
    expect(screen.getByText('AI off - no services yet')).toBeTruthy();
    expect(screen.getByText('Finish setup ›')).toBeTruthy();
    // The paused row would normally raise the approval surfaces; blocked mutes them all.
    expect(screen.queryByTestId('approval-banner')).toBeNull();
    expect(screen.queryByText('Approve')).toBeNull();
    // A manual pause is not shown while blocked either.
    expect(screen.queryByTestId('ai-paused-notice')).toBeNull();
  });

  it('with no address: names the address gap', async () => {
    mockBlockedClient({ services: [{ service_id: 's1' }], address: null });

    await renderInbox();

    await waitFor(() => expect(screen.getByText('AI off - no address yet')).toBeTruthy());
  });

  it('with neither: names the unfinished setup', async () => {
    mockBlockedClient({ services: [], address: null });

    await renderInbox();

    await waitFor(() => expect(screen.getByText('AI off - setup unfinished')).toBeTruthy());
  });
});

// Every string on this screen resolves through t(); switching the active
// language must fully repaint the screen in French, never silently keep an
// English string (a missing-key fallback would be invisible otherwise,
// since the English and French copy differ everywhere checked here).
describe('InboxScreen - French locale (no fallback leakage)', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('renders the header, pill, search field, filters and empty state in French', async () => {
    await i18n.changeLanguage('fr');
    mockClient(jest.fn().mockResolvedValue({ conversations: [] }));

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Messages')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('IA active')).toBeTruthy());
    expect(screen.getByPlaceholderText('Rechercher')).toBeTruthy();
    expect(screen.getByText('Tous')).toBeTruthy();
    expect(screen.getByText('Non lus')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Aucune conversation pour l’instant.')).toBeTruthy());

    expect(screen.queryByText('Inbox')).toBeNull();
    expect(screen.queryByText('AI on')).toBeNull();
    expect(screen.queryByPlaceholderText('Search conversations')).toBeNull();
    expect(screen.queryByText('All')).toBeNull();
    expect(screen.queryByText('No conversations yet.')).toBeNull();
  });

  it('renders swipe-action labels and the undo toast in French', async () => {
    await i18n.changeLanguage('fr');
    const { patch } = mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: 'dispo demain ?', last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }),
    );

    await renderInbox();

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    within(screen.getByTestId('swipe-pin-c1')).getByText('Épingler');
    within(screen.getByTestId('swipe-mute-c1')).getByText('Muet');
    within(screen.getByTestId('swipe-archive-c1')).getByText('Archiver');

    fireEvent.press(screen.getByTestId('swipe-archive-c1'));

    await waitFor(() => expect(patch).toHaveBeenCalledWith('/conversations/c1', { archived: true }));
    expect(screen.getByText('Conversation archivée')).toBeTruthy();
    expect(screen.getByText('Annuler')).toBeTruthy();
    expect(screen.queryByText('Conversation archived')).toBeNull();
    expect(screen.queryByText('Undo')).toBeNull();
  });
});
