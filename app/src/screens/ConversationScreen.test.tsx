import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { Linking, Text } from 'react-native';
import type { ConversationDetail } from '../api/conversationDetail';
import { fetchConversationDetail } from '../api/conversationDetail';
import { fetchTenantSettings } from '../api/tenant';
import { searchCustomers } from '../api/customer';
import { requestMediaUploadUrl, uploadMediaFile } from '../api/media';
import { deleteMessage, editMessage } from '../api/messageActions';
import { forwardMessage, reactToMessage } from '../api/messageExtras';
import { resumeConversation, sendManualImageMessage, sendManualMessage, takeoverConversation } from '../api/takeover';
import { markConversationRead } from '../api/read';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { ConversationScreen } from './ConversationScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/conversationDetail');
jest.mock('../api/tenant');
jest.mock('../api/takeover');
jest.mock('../api/read');
jest.mock('../api/messageActions');
jest.mock('../api/messageExtras');
jest.mock('../api/customer');
jest.mock('../api/media');
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve()) }));

// Jest hoists jest.mock() above imports, but allows referencing
// identifiers prefixed with "mock" across that boundary - avoids the
// inline require() that a factory-scoped component would otherwise need.
function mockApprovalCard({ draft }: { draft: { text: string } }) {
  return <Text testID="approval-card">{draft.text}</Text>;
}
jest.mock('../components/ApprovalCard', () => ({ ApprovalCard: mockApprovalCard }));

const Stack = createNativeStackNavigator<InboxStackParamList>();

const NO_FLOW_PROGRESS: ConversationDetail['flow_progress'] = { current_step: null, completed_steps: [], steps: [] };

let activeQueryClient: QueryClient | undefined;

function CustomerSheetRouteProbe({ route }: NativeStackScreenProps<InboxStackParamList, 'CustomerSheet'>) {
  return (
    <Text>
      customer-sheet:{route.params.customerId}/{route.params.customerName}
    </Text>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() });
  // Mark-on-open fires on every conversation open; default it to a resolved
  // no-op so tests that don't care about it don't hit an unhandled rejection.
  (markConversationRead as jest.Mock).mockResolvedValue(undefined);
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderConversation(conversationId = 'c1', customerName = 'Jamal', seedUnread?: number) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
  // The screen sources the unread count from the inbox list's query cache, so
  // seed it the way a real inbox->conversation navigation would have.
  if (seedUnread !== undefined) {
    queryClient.setQueryData(['conversations'], [{ conversation_id: conversationId, unread_count: seedUnread }]);
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="Conversation">
          <Stack.Screen name="Conversation" component={ConversationScreen} initialParams={{ conversationId, customerName }} />
          <Stack.Screen name="CustomerSheet" component={CustomerSheetRouteProbe} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('ConversationScreen', () => {
  it('renders messages oldest first and no approval card when there is no pending draft', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z' },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('salut')).toBeTruthy());
    expect(screen.getByText('bonjour !')).toBeTruthy();
    expect(screen.queryByTestId('approval-card')).toBeNull();
  });

  it('shows the "AI is replying" typing indicator when auto and the last message is the customer\'s', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'text', content: 'bonjour ?', sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('writing a reply…')).toBeTruthy());
  });

  it('hides the typing indicator and shows AI-off when the global kill switch is on', async () => {
    (fetchTenantSettings as jest.Mock).mockResolvedValue({ ai_globally_paused: true });
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'text', content: 'bonjour ?', sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('AI off · kill switch on')).toBeTruthy());
    expect(screen.queryByText('writing a reply…')).toBeNull();
    // No per-chat Take over button while the AI is globally off.
    expect(screen.queryByText('Take over')).toBeNull();
  });

  it('hides the typing indicator when the AI is not in auto mode', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'manual',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'text', content: 'bonjour ?', sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour ?')).toBeTruthy());
    expect(screen.queryByText('writing a reply…')).toBeNull();
  });

  it('renders the approval card when there is a pending draft', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'paused',
      messages: [],
      pending_draft: { draft_id: 'd1', purpose: 'confirm_approve', path_chosen: null, booking_id: 'b1', text: 'Parfait !' },
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByTestId('approval-card')).toBeTruthy());
    expect(screen.getByText('Parfait !')).toBeTruthy();
  });

  it('renders a media message with no media_url as a labelled placeholder', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'image', content: null, sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('📷 Photo')).toBeTruthy());
    expect(screen.queryByText('[image attachment]')).toBeNull();
  });

  it('shows an error state when the request fails', async () => {
    (fetchConversationDetail as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Could not load this conversation.')).toBeTruthy());
  });

  it('renders the flow progress steps when the conversation has a configured flow', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: {
        current_step: 'schedule',
        completed_steps: ['greeting'],
        steps: [
          { key: 'greeting', required: true },
          { key: 'schedule', required: true },
        ],
      },
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Greeting')).toBeTruthy());
    expect(screen.getByText('Slot')).toBeTruthy();
  });

  it('shows a Take over button when ai_status is auto, and calls takeoverConversation on tap', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (takeoverConversation as jest.Mock).mockResolvedValue({ ai_status: 'manual' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Take over')).toBeTruthy());
    expect(screen.queryByText('Resume AI')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Take over'));
    });

    await waitFor(() => expect(takeoverConversation).toHaveBeenCalledWith(expect.anything(), 'c1'));
  });

  it('shows a Resume AI button when ai_status is manual, and calls resumeConversation on tap', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'manual',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (resumeConversation as jest.Mock).mockResolvedValue({ ai_status: 'auto' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Resume AI')).toBeTruthy());
    expect(screen.queryByText('Take over')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Resume AI'));
    });

    await waitFor(() => expect(resumeConversation).toHaveBeenCalledWith(expect.anything(), 'c1'));
  });

  it('typing a message and tapping Send calls sendManualMessage and clears the input', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (sendManualMessage as jest.Mock).mockResolvedValue({ message_id: 'm1' });

    await renderConversation();

    await waitFor(() => expect(screen.getByPlaceholderText('Message… (typing takes over)')).toBeTruthy());
    const input = screen.getByPlaceholderText('Message… (typing takes over)');

    await act(async () => {
      fireEvent.changeText(input, 'On my way');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() => expect(sendManualMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'On my way', undefined));
    expect(input.props.value).toBe('');
  });

  it('shows an error message when sending a manual message fails', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (sendManualMessage as jest.Mock).mockRejectedValue(new Error('network error'));

    await renderConversation();

    const input = await screen.findByPlaceholderText('Message… (typing takes over)');
    await act(async () => {
      fireEvent.changeText(input, 'On my way');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() => expect(screen.getByText('Could not send this message. Try again.')).toBeTruthy());
  });

  it('shows a Customer header button once loaded, and navigates to the customer sheet on tap', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByLabelText('Customer')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Customer'));
    });

    await waitFor(() => expect(screen.getByText('customer-sheet:cust1/Jamal')).toBeTruthy());
  });

  it('offers Edit/Delete in the actions sheet for a sent own message but not for a customer or in-flight message', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null },
        { message_id: 'm3', author: 'provider', kind: 'text', content: 'sending now', sent_at: '2026-01-01T10:02:00Z', wa_message_id: null, deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    // No inline Edit/Delete on the bubbles - that surface was removed.
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();

    // Long-pressing an own confirmed message opens the sheet with Edit + Delete.
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    expect(screen.getByText('Edit')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText('Cancel'));
    });

    // A customer message's sheet has no Edit/Delete.
    await act(async () => {
      fireEvent(screen.getByTestId('message-m1'), 'longPress');
    });
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText('Cancel'));
    });

    // An in-flight own message (no wa_message_id) also has no Edit/Delete.
    await act(async () => {
      fireEvent(screen.getByTestId('message-m3'), 'longPress');
    });
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
  });

  it('shows delivery ticks on own messages (double once confirmed by WhatsApp) and none on customer messages', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null },
        { message_id: 'm3', author: 'provider', kind: 'text', content: 'sending now', sent_at: '2026-01-01T10:02:00Z', wa_message_id: null, deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    // agent message is WhatsApp-confirmed -> double tick; provider still sending -> single tick.
    expect(screen.getByText('✓✓')).toBeTruthy();
    expect(screen.getByText('✓')).toBeTruthy();
  });

  it('shows Message deleted for a soft-deleted own message instead of its content', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'agent', kind: 'text', content: 'oops', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: '2026-01-01T10:05:00Z' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Message deleted')).toBeTruthy());
    expect(screen.queryByText('oops')).toBeNull();
  });

  it('editing an own message calls editMessage with the new text and exits edit mode', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (editMessage as jest.Mock).mockResolvedValue({ status: 'edited' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Edit'));
    });

    const input = screen.getByDisplayValue('bonjour !');
    await act(async () => {
      fireEvent.changeText(input, 'bonjour, corrige !');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });

    await waitFor(() => expect(editMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2', 'bonjour, corrige !'));
  });

  it('deleting an own message calls deleteMessage', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (deleteMessage as jest.Mock).mockResolvedValue(undefined);

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Delete'));
    });

    await waitFor(() => expect(deleteMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2'));
  });

  it('copies a message to the clipboard from the actions sheet', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Copy'));
    });

    await waitFor(() => expect(Clipboard.setStringAsync as jest.Mock).toHaveBeenCalledWith('bonjour !'));
  });

  it('inserts a date divider before the first message of each calendar day', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'jour un', sent_at: '2020-03-10T09:00:00Z', wa_message_id: 'wa1', deleted_at: null },
        { message_id: 'm2', author: 'customer', kind: 'text', content: 'jour un bis', sent_at: '2020-03-10T11:00:00Z', wa_message_id: 'wa2', deleted_at: null },
        { message_id: 'm3', author: 'customer', kind: 'text', content: 'jour deux', sent_at: '2020-03-11T09:00:00Z', wa_message_id: 'wa3', deleted_at: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    // Old dates fall back to DD-MM labels; one divider per day, not per message.
    await waitFor(() => expect(screen.getByText('10-03')).toBeTruthy());
    expect(screen.getByText('11-03')).toBeTruthy();
  });

  it('shows no Take over / Resume button while paused (the action lives in the approval card)', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'paused',
      messages: [],
      pending_draft: { draft_id: 'd1', purpose: 'confirm_approve', path_chosen: null, booking_id: 'b1', text: 'Parfait !' },
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('AI paused · awaiting your approval')).toBeTruthy());
    expect(screen.queryByText('Take over')).toBeNull();
    expect(screen.queryByText('Resume AI')).toBeNull();
  });

  it('previews an image message inline (with its caption) and opens a full-screen in-app viewer on tap, never a browser', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        {
          message_id: 'm1',
          author: 'customer',
          kind: 'image',
          content: 'regardez ca',
          sent_at: '2026-01-01T10:00:00Z',
          wa_message_id: 'wa1',
          deleted_at: null,
          media_url: 'https://example.test/photo.jpg',
        },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    // The presigned URL is wired straight into the <Image> source, so the
    // photo previews (this is the render the "photo not showing" bug hit).
    const image = await screen.findByTestId('message-image');
    expect(image.props.source).toEqual({ uri: 'https://example.test/photo.jpg' });
    expect(screen.getByText('regardez ca')).toBeTruthy();
    expect(screen.queryByText('[image attachment]')).toBeNull();
    // No full-screen viewer until tapped.
    expect(screen.queryByTestId('message-image-full')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open photo'));
    });

    // Tapping opens an in-app full-screen viewer (Modal), not a browser.
    const full = await screen.findByTestId('message-image-full');
    expect(full.props.source).toEqual({ uri: 'https://example.test/photo.jpg' });
    expect(openUrlSpy).not.toHaveBeenCalled();
    openUrlSpy.mockRestore();
  });

  it('falls back to the 📷 Photo placeholder when the inline image fails to load (e.g. expired presign)', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        {
          message_id: 'm1',
          author: 'customer',
          kind: 'image',
          content: 'regardez ca',
          sent_at: '2026-01-01T10:00:00Z',
          wa_message_id: 'wa1',
          deleted_at: null,
          media_url: 'https://example.test/expired.jpg',
        },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    const image = await screen.findByTestId('message-image');
    // Simulate the <Image> failing to load the presigned URL.
    await act(async () => {
      fireEvent(image, 'error', { nativeEvent: { error: 'load failed' } });
    });

    await waitFor(() => expect(screen.getByText('📷 Photo')).toBeTruthy());
    // The broken image is gone; the caption still shows via the placeholder.
    expect(screen.queryByTestId('message-image')).toBeNull();
    expect(screen.getByText('regardez ca')).toBeTruthy();
  });

  it('shows a labelled placeholder when an image has no media_url yet', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'image', content: null, sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('📷 Photo')).toBeTruthy());
    expect(screen.queryByTestId('message-image')).toBeNull();
  });

  it('shows a voice-note placeholder when an audio message has no media_url yet', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'audio', content: null, sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: null },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('🎤 Voice note')).toBeTruthy());
    // No play control without a file.
    expect(screen.queryByText('Play')).toBeNull();
  });

  it('renders an audio message with a play/pause player', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'audio', content: null, sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: 'https://example.test/note.ogg' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Voice note')).toBeTruthy());
    expect(screen.getByText('Play')).toBeTruthy();
    expect(screen.getByText('Pause')).toBeTruthy();
  });

  it('renders a document message as a button that opens the file', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'document', content: 'contrat.pdf', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: 'https://example.test/contrat.pdf' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('contrat.pdf')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('contrat.pdf'));
    });

    expect(openUrlSpy).toHaveBeenCalledWith('https://example.test/contrat.pdf');
    openUrlSpy.mockRestore();
  });

  it('attaching and sending an image uploads it and sends a manual image message', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///tmp/photo.jpg', mimeType: 'image/jpeg' }],
    });
    (requestMediaUploadUrl as jest.Mock).mockResolvedValue({ media_s3_key: 'tenants/t1/outbound/img1', upload_url: 'https://example.test/upload' });
    (uploadMediaFile as jest.Mock).mockResolvedValue(undefined);
    (sendManualImageMessage as jest.Mock).mockResolvedValue({ message_id: 'm1' });

    await renderConversation();

    await waitFor(() => expect(screen.getByLabelText('Attach')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Attach'));
    });

    await waitFor(() => expect(requestMediaUploadUrl).toHaveBeenCalledWith(expect.anything(), 'c1', 'image/jpeg'));
    expect(uploadMediaFile).toHaveBeenCalledWith('https://example.test/upload', 'file:///tmp/photo.jpg', 'image/jpeg');
    expect(sendManualImageMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'tenants/t1/outbound/img1', '');
  });

  it('does not upload anything when the user cancels the image picker', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: null });

    await renderConversation();

    await waitFor(() => expect(screen.getByLabelText('Attach')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Attach'));
    });

    expect(requestMediaUploadUrl).not.toHaveBeenCalled();
  });

  it('renders per-message status ticks: single for sent, double for delivered/read, Failed for failed', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'agent', kind: 'text', content: 'un', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: null, status: 'sent', quoted_wa_message_id: null, reactions: [] },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'deux', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null, media_url: null, status: 'read', quoted_wa_message_id: null, reactions: [] },
        { message_id: 'm3', author: 'agent', kind: 'text', content: 'trois', sent_at: '2026-01-01T10:02:00Z', wa_message_id: 'wa3', deleted_at: null, media_url: null, status: 'failed', quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('un')).toBeTruthy());
    expect(screen.getByText('✓')).toBeTruthy();
    expect(screen.getByText('✓✓')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
  });

  it('renders reaction badges on a bubble from reactions[], grouping duplicates with a count', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        {
          message_id: 'm1',
          author: 'agent',
          kind: 'text',
          content: 'merci !',
          sent_at: '2026-01-01T10:00:00Z',
          wa_message_id: 'wa1',
          deleted_at: null,
          media_url: null,
          status: 'read',
          quoted_wa_message_id: null,
          reactions: [
            { actor: 'customer', emoji: '❤️' },
            { actor: 'agent', emoji: '❤️' },
          ],
        },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('merci !')).toBeTruthy());
    expect(screen.getByText('❤️')).toBeTruthy();
    // Two identical reactions collapse to one badge with a count of 2.
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('renders a missed-call card for a system/missed_call row', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'system', content: 'missed_call', sent_at: '2026-01-01T13:50:00Z', wa_message_id: null, deleted_at: null, media_url: null, status: null, quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('Missed call')).toBeTruthy());
  });

  it('renders a location message as a card that opens the maps app on tap', async () => {
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'location', content: '48.8566,2.3522', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: null, status: null, quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('48.8566, 2.3522')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('48.8566, 2.3522'));
    });
    expect(openUrlSpy).toHaveBeenCalledWith('https://maps.google.com/?q=48.8566,2.3522');
    openUrlSpy.mockRestore();
  });

  it('reacting to a message from the actions sheet calls reactToMessage; tapping the active emoji removes it', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'bonjour !', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null, media_url: null, status: 'read', quoted_wa_message_id: null, reactions: [{ actor: 'agent', emoji: '❤️' }] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (reactToMessage as jest.Mock).mockResolvedValue({ status: 'reacted', emoji: '' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('bonjour !')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    // The active (agent) reaction is ❤️, so tapping it removes it (empty emoji).
    await act(async () => {
      fireEvent.press(screen.getByLabelText('React ❤️'));
    });
    await waitFor(() => expect(reactToMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2', ''));

    // Tapping a different emoji reacts with that emoji.
    (reactToMessage as jest.Mock).mockClear();
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('React 👍'));
    });
    await waitFor(() => expect(reactToMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2', '👍'));
  });

  it('replying stages a quote preview and sends with quoted_message_id', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'manual',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'quel horaire ?', sent_at: '2026-01-01T10:00:00Z', wa_message_id: 'wa1', deleted_at: null, media_url: null, status: null, quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (sendManualMessage as jest.Mock).mockResolvedValue({ message_id: 'm2' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('quel horaire ?')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m1'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Reply'));
    });

    // The composer now shows a cancel-reply affordance for the staged quote.
    await waitFor(() => expect(screen.getByLabelText('Cancel reply')).toBeTruthy());

    const input = screen.getByPlaceholderText('Message… (typing takes over)');
    await act(async () => {
      fireEvent.changeText(input, 'à 15h');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() => expect(sendManualMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'à 15h', 'm1'));
  });

  it('forwarding a message to a typed E.164 number calls forwardMessage', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'voici l\'adresse', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null, media_url: null, status: 'read', quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (searchCustomers as jest.Mock).mockResolvedValue([]);
    (forwardMessage as jest.Mock).mockResolvedValue({ status: 'forwarded', to_phone_number: '+33611223344' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText("voici l'adresse")).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Forward'));
    });

    const search = await screen.findByPlaceholderText('Search contacts');
    await act(async () => {
      fireEvent.changeText(search, '+33611223344');
    });
    // A valid E.164 entry offers a direct forward button showing the number.
    await waitFor(() => expect(screen.getByText('Forward')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('+33611223344'));
    });

    await waitFor(() => expect(forwardMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2', '+33611223344'));
  });

  it('forwarding a message to a searched contact calls forwardMessage with their number', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'a demain', sent_at: '2026-01-01T10:01:00Z', wa_message_id: 'wa2', deleted_at: null, media_url: null, status: 'read', quoted_wa_message_id: null, reactions: [] },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    (searchCustomers as jest.Mock).mockResolvedValue([{ customer_id: 'cust9', display_name: 'Sofia', phone_number: '+33600000025' }]);
    (forwardMessage as jest.Mock).mockResolvedValue({ status: 'forwarded', to_phone_number: '+33600000025' });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('a demain')).toBeTruthy());
    await act(async () => {
      fireEvent(screen.getByTestId('message-m2'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Forward'));
    });

    const search = await screen.findByPlaceholderText('Search contacts');
    await act(async () => {
      fireEvent.changeText(search, 'Sof');
    });
    const contact = await screen.findByText('Sofia');
    await act(async () => {
      fireEvent.press(contact);
    });

    await waitFor(() => expect(forwardMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2', '+33600000025'));
  });

  it('marks the conversation read on open and invalidates the conversations list', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });
    const invalidateSpy = jest.spyOn(QueryClient.prototype, 'invalidateQueries');

    await renderConversation();

    await waitFor(() => expect(markConversationRead).toHaveBeenCalledWith(expect.anything(), 'c1'));
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['conversations'] }));
    invalidateSpy.mockRestore();
  });

  it('shows an "unread messages" divider when the conversation has unread messages', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'un', sent_at: '2026-01-01T10:00:00Z' },
        { message_id: 'm2', author: 'agent', kind: 'text', content: 'deux', sent_at: '2026-01-01T10:01:00Z' },
        { message_id: 'm3', author: 'customer', kind: 'text', content: 'trois', sent_at: '2026-01-01T10:02:00Z' },
        { message_id: 'm4', author: 'customer', kind: 'text', content: 'quatre', sent_at: '2026-01-01T10:03:00Z' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    // Two unread means the last two inbound (customer) messages are unread, so
    // the divider anchors on the oldest of those (m3).
    await renderConversation('c1', 'Jamal', 2);

    await waitFor(() => expect(screen.getByText('Unread messages')).toBeTruthy());
  });

  it('shows no unread divider when the conversation has no unread messages', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'auto',
      messages: [{ message_id: 'm1', author: 'customer', kind: 'text', content: 'salut', sent_at: '2026-01-01T10:00:00Z' }],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation('c1', 'Jamal', 0);

    await waitFor(() => expect(screen.getByText('salut')).toBeTruthy());
    expect(screen.queryByText('Unread messages')).toBeNull();
  });

  it('prints the time footer only at the end of a run of same-author messages', async () => {
    (fetchConversationDetail as jest.Mock).mockResolvedValue({
      conversation_id: 'c1',
      customer_id: 'cust1',
      customer_name: 'Jamal',
      ai_status: 'manual',
      messages: [
        // Two consecutive customer messages one minute apart: only the last of
        // the run shows a time. The following agent message is a new run, so the
        // second customer message (run boundary) also shows a time.
        { message_id: 'm1', author: 'customer', kind: 'text', content: 'un', sent_at: '2026-01-01T10:00:00Z' },
        { message_id: 'm2', author: 'customer', kind: 'text', content: 'deux', sent_at: '2026-01-01T10:01:00Z' },
        { message_id: 'm3', author: 'agent', kind: 'text', content: 'trois', sent_at: '2026-01-01T10:02:00Z' },
      ],
      pending_draft: null,
      flow_progress: NO_FLOW_PROGRESS,
    });

    await renderConversation();

    await waitFor(() => expect(screen.getByText('un')).toBeTruthy());
    // Three messages, but m1 is mid-run so its time is grouped away: exactly two
    // HH:MM footers (m2 the customer-run end, m3 the last message).
    const times = screen.queryAllByText(/^\d{2}:\d{2}$/);
    expect(times).toHaveLength(2);
  });
});
