import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { ApiClient } from '../api/client';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { NewChatScreen } from './NewChatScreen';

jest.mock('../api/useApiClient');

const Stack = createNativeStackNavigator<InboxStackParamList>();

let activeQueryClient: QueryClient | undefined;

function ConversationStub() {
  return <Text>conversation-screen</Text>;
}
function CustomerStub() {
  return <Text>customer-screen</Text>;
}

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function mockClient(get: ApiClient['get']) {
  (useApiClient as jest.Mock).mockReturnValue({ get });
}

async function renderNewChat() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="NewChat">
          <Stack.Screen name="NewChat" component={NewChatScreen} />
          <Stack.Screen name="Conversation" component={ConversationStub} />
          <Stack.Screen name="CustomerSheet" component={CustomerStub} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('NewChatScreen', () => {
  it('lists conversation contacts by default and opens the existing chat on tap', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: null, last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }) as unknown as ApiClient['get'],
    );
    await renderNewChat();

    await waitFor(() => expect(screen.getByText('New conversation')).toBeTruthy());
    expect(screen.getByText('Contacts')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    expect(screen.getByText('No number on file')).toBeTruthy();

    fireEvent.press(screen.getByTestId('newchat-contact-c1'));
    await waitFor(() => expect(screen.getByText('conversation-screen')).toBeTruthy());
  });

  it('runs the customer name/phone search when typing and shows the phone number', async () => {
    const get = jest.fn(async (path: string) => {
      if (path.startsWith('/customers')) {
        return { customers: [{ customer_id: 'cust9', display_name: 'Sofia M.', phone_number: '+33 6 00 00 00 22' }] };
      }
      return { conversations: [] };
    });
    mockClient(get as unknown as ApiClient['get']);
    await renderNewChat();

    const input = await screen.findByPlaceholderText('Name or phone number');
    fireEvent.changeText(input, 'sofia');

    await waitFor(() => expect(screen.getByText('Sofia M.')).toBeTruthy());
    expect(get).toHaveBeenCalledWith('/customers?search=sofia');
    expect(screen.getByText('+33 6 00 00 00 22')).toBeTruthy();

    fireEvent.press(screen.getByTestId('newchat-contact-cust9'));
    await waitFor(() => expect(screen.getByText('customer-screen')).toBeTruthy());
  });

  it('shows the empty result message when a search returns nothing', async () => {
    mockClient((async () => ({ customers: [] })) as unknown as ApiClient['get']);
    await renderNewChat();

    const input = await screen.findByPlaceholderText('Name or phone number');
    fireEvent.changeText(input, 'zzz');
    await waitFor(() => expect(screen.getByText('No matches')).toBeTruthy());
  });

  it('tags regulars with the clay REGULAR chip and sets phone numbers in mono', async () => {
    const get = jest.fn(async (path: string) => {
      if (path.startsWith('/customers')) {
        return {
          customers: [
            { customer_id: 'r1', display_name: 'Jamal B.', phone_number: '+33 6 00 00 00 23', tags: ['Régulier', 'Préfère le soir'] },
            { customer_id: 'r2', display_name: 'Nadia K.', phone_number: '+33 6 00 00 00 01', tags: ['Curieuse'] },
          ],
        };
      }
      return { conversations: [] };
    });
    mockClient(get as unknown as ApiClient['get']);
    await renderNewChat();

    fireEvent.changeText(await screen.findByPlaceholderText('Name or phone number'), 'a');

    await waitFor(() => expect(screen.getByText('Jamal B.')).toBeTruthy());
    // Only the customer whose tags match régulier/regular gets the chip.
    expect(screen.getAllByText('Regular')).toHaveLength(1);
    // Phone numbers render in JetBrains Mono per the design's type rules.
    expect(screen.getByText('+33 6 00 00 00 23')).toHaveStyle({ fontFamily: 'JetBrainsMono_500Medium' });
  });

  it('keeps the no-number fallback out of the mono face and unbadged', async () => {
    mockClient(
      jest.fn().mockResolvedValue({
        conversations: [
          { conversation_id: 'c1', customer_name: 'Jamal B.', last_message_preview: null, last_message_at: null, unread_count: 0, ai_status: 'auto' },
        ],
      }) as unknown as ApiClient['get'],
    );
    await renderNewChat();

    await waitFor(() => expect(screen.getByText('No number on file')).toBeTruthy());
    expect(screen.getByText('No number on file')).toHaveStyle({ fontFamily: 'HankenGrotesk_400Regular' });
    expect(screen.queryByText('Regular')).toBeNull();
  });
});
