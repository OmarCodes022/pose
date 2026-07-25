import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Linking, Text } from 'react-native';
import type { ConversationDetail } from '../api/conversationDetail';
import { fetchConversationDetail } from '../api/conversationDetail';
import { requestMediaUploadUrl, uploadMediaFile } from '../api/media';
import { deleteMessage, editMessage } from '../api/messageActions';
import { resumeConversation, sendManualImageMessage, sendManualMessage, takeoverConversation } from '../api/takeover';
import { useApiClient } from '../api/useApiClient';
import type { InboxStackParamList } from '../navigation/types';
import { ConversationScreen } from './ConversationScreen';

jest.mock('../api/useApiClient');
jest.mock('../api/conversationDetail');
jest.mock('../api/takeover');
jest.mock('../api/messageActions');
jest.mock('../api/media');
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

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
});

afterEach(() => {
  activeQueryClient?.clear();
  activeQueryClient = undefined;
});

function renderConversation(conversationId = 'c1', customerName = 'Jamal') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  activeQueryClient = queryClient;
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

  it('renders non-text messages as an attachment label', async () => {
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

    await waitFor(() => expect(screen.getByText('[image attachment]')).toBeTruthy());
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

    await waitFor(() => expect(screen.getByPlaceholderText('Type a message...')).toBeTruthy());
    const input = screen.getByPlaceholderText('Type a message...');

    await act(async () => {
      fireEvent.changeText(input, 'On my way');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });

    await waitFor(() => expect(sendManualMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'On my way'));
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

    const input = await screen.findByPlaceholderText('Type a message...');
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

  it('shows Edit/Delete on a sent own message but not on a customer message or an in-flight own message', async () => {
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
    expect(screen.getAllByText('Edit')).toHaveLength(1);
    expect(screen.getAllByText('Delete')).toHaveLength(1);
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

    await waitFor(() => expect(screen.getByText('Edit')).toBeTruthy());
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

    await waitFor(() => expect(screen.getByText('Delete')).toBeTruthy());
    await act(async () => {
      fireEvent.press(screen.getByText('Delete'));
    });

    await waitFor(() => expect(deleteMessage).toHaveBeenCalledWith(expect.anything(), 'c1', 'm2'));
  });

  it('renders an image message with its caption inline', async () => {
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

    await waitFor(() => expect(screen.getByText('regardez ca')).toBeTruthy());
    expect(screen.queryByText('[image attachment]')).toBeNull();
  });

  it('falls back to the attachment label when an image has no media_url yet', async () => {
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

    await waitFor(() => expect(screen.getByText('[image attachment]')).toBeTruthy());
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
});
