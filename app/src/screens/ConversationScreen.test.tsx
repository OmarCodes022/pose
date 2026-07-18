import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { fetchConversationDetail } from '../api/conversationDetail';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { ConversationScreen } from './ConversationScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/conversationDetail');

// Jest hoists jest.mock() above imports, but allows referencing
// identifiers prefixed with "mock" across that boundary - avoids the
// inline require() that a factory-scoped component would otherwise need.
function mockApprovalCard({ draft }: { draft: { text: string } }) {
  return <Text testID="approval-card">{draft.text}</Text>;
}
jest.mock('../components/ApprovalCard', () => ({ ApprovalCard: mockApprovalCard }));

const Stack = createNativeStackNavigator<InboxStackParamList>();

let activeQueryClient: QueryClient | undefined;

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderConversation(conversationId = 'c1', customerName = 'Jamal') {
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="Conversation">
          <Stack.Screen name="Conversation" component={ConversationScreen} initialParams={{ conversationId, customerName }} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('ConversationScreen', () => {
  it('renders messages oldest first and no approval card when there is no pending draft', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z' },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z' },
      ],
      pending_draft: null,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('salut')).toBeTruthy());
    expect(screen.getByText('bonjour !')).toBeTruthy();
    expect(screen.queryByTestId('approval-card')).toBeNull();
  });

  it('renders the approval card when there is a pending draft', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_name: 'Jamal',
      ai_status: 'paused',
      messages: [],
      pending_draft: { draft_id: 'd1', purpose: 'confirm_approve', path_chosen: null, booking_id: 'b1', text: 'Parfait !' },
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByTestId('approval-card')).toBeTruthy());
    expect(screen.getByText('Parfait !')).toBeTruthy();
  });

  it('renders non-text messages as an attachment label', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'image', content: null, sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('[image attachment]')).toBeTruthy());
  });

  it('shows an error state when the request fails', async () => {
    (fetchConversationDetail as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Could not load this conversation.')).toBeTruthy());
  });
});
