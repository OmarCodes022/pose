import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { ApiClient } from '../api/client';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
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
