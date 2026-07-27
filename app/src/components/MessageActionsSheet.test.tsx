import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import type { ApiClient } from '../api/client';
import type { ConversationMessage } from '../api/conversationDetail';
import { searchCustomers } from '../api/customer';
import { deleteMessage, editMessage } from '../api/messageActions';
import { forwardMessage, reactToMessage } from '../api/messageExtras';
import { EditMessageSheet, ForwardSheet, MessageActionsSheet } from './MessageActionsSheet';

jest.mock('../api/messageActions');
jest.mock('../api/messageExtras');
jest.mock('../api/customer');
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve()) }));

const client = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } as unknown as ApiClient;

function msg(overrides: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    message_id: 'm1',
    author: 'agent',
    kind: 'text',
    content: 'bonjour !',
    sent_at: '2026-01-01T10:00:00Z',
    wa_message_id: 'wa1',
    deleted_at: null,
    media_url: null,
    status: 'read',
    quoted_wa_message_id: null,
    reactions: [],
    ...overrides,
  };
}

const handlers = {
  onClose: jest.fn(),
  onEdit: jest.fn(),
  onReply: jest.fn(),
  onForward: jest.fn(),
  onChanged: jest.fn(),
};

beforeEach(() => jest.clearAllMocks());

describe('MessageActionsSheet', () => {
  it('offers the six-emoji reaction row, Reply/Forward/Copy, then Edit and Delete for an own text message', async () => {
    await render(<MessageActionsSheet message={msg()} conversationId="c1" client={client} {...handlers} />);

    for (const emoji of ['❤️', '👍', '😊', '🙏', '✅', '😮']) {
      expect(screen.getByLabelText(`React ${emoji}`)).toBeTruthy();
    }
    expect(screen.getByText('Reply')).toBeTruthy();
    expect(screen.getByText('Forward')).toBeTruthy();
    expect(screen.getByText('Copy')).toBeTruthy();
    expect(screen.getByText('Edit')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
    expect(screen.getByText('Cancel')).toBeTruthy();
  });

  it('hides Edit/Delete for a customer message but keeps Reply/Forward/Copy', async () => {
    await render(<MessageActionsSheet message={msg({ author: 'customer' })} conversationId="c1" client={client} {...handlers} />);

    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.getByText('Reply')).toBeTruthy();
    expect(screen.getByText('Forward')).toBeTruthy();
    expect(screen.getByText('Copy')).toBeTruthy();
  });

  it('reacts with a tapped emoji and removes the active one on a second tap', async () => {
    (reactToMessage as jest.Mock).mockResolvedValue({ status: 'reacted', emoji: '👍' });
    const { rerender } = await render(<MessageActionsSheet message={msg()} conversationId="c1" client={client} {...handlers} />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('React 👍'));
    });
    await waitFor(() => expect(reactToMessage).toHaveBeenCalledWith(client, 'c1', 'm1', '👍'));

    // With our own 👍 active, tapping it again clears the reaction.
    (reactToMessage as jest.Mock).mockClear();
    await rerender(
      <MessageActionsSheet message={msg({ reactions: [{ actor: 'agent', emoji: '👍' }] })} conversationId="c1" client={client} {...handlers} />,
    );
    await act(async () => {
      fireEvent.press(screen.getByLabelText('React 👍'));
    });
    await waitFor(() => expect(reactToMessage).toHaveBeenCalledWith(client, 'c1', 'm1', ''));
  });

  it('routes Reply and Forward through their callbacks and closes', async () => {
    await render(<MessageActionsSheet message={msg()} conversationId="c1" client={client} {...handlers} />);

    await act(async () => {
      fireEvent.press(screen.getByText('Reply'));
    });
    expect(handlers.onReply).toHaveBeenCalledWith(expect.objectContaining({ message_id: 'm1' }));
    expect(handlers.onClose).toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByText('Forward'));
    });
    expect(handlers.onForward).toHaveBeenCalledWith(expect.objectContaining({ message_id: 'm1' }));
  });

  it('copies the message text to the clipboard', async () => {
    await render(<MessageActionsSheet message={msg()} conversationId="c1" client={client} {...handlers} />);
    await act(async () => {
      fireEvent.press(screen.getByText('Copy'));
    });
    await waitFor(() => expect(Clipboard.setStringAsync as jest.Mock).toHaveBeenCalledWith('bonjour !'));
  });

  it('deletes the message via the API', async () => {
    (deleteMessage as jest.Mock).mockResolvedValue(undefined);
    await render(<MessageActionsSheet message={msg()} conversationId="c1" client={client} {...handlers} />);
    await act(async () => {
      fireEvent.press(screen.getByText('Delete'));
    });
    await waitFor(() => expect(deleteMessage).toHaveBeenCalledWith(client, 'c1', 'm1'));
    expect(handlers.onChanged).toHaveBeenCalled();
  });
});

describe('EditMessageSheet', () => {
  it('saves the edited text through the API', async () => {
    (editMessage as jest.Mock).mockResolvedValue({ status: 'edited' });
    const onClose = jest.fn();
    const onChanged = jest.fn();
    await render(<EditMessageSheet message={msg()} conversationId="c1" client={client} onClose={onClose} onChanged={onChanged} />);

    await act(async () => {
      fireEvent.changeText(screen.getByDisplayValue('bonjour !'), 'bonjour, corrige !');
    });
    await act(async () => {
      fireEvent.press(screen.getByText('Save'));
    });

    await waitFor(() => expect(editMessage).toHaveBeenCalledWith(client, 'c1', 'm1', 'bonjour, corrige !'));
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ForwardSheet', () => {
  it('forwards to a searched contact, flips its button to Sent and stays open', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([{ customer_id: 'cust9', display_name: 'Sofia', phone_number: '+33600000025' }]);
    (forwardMessage as jest.Mock).mockResolvedValue({ status: 'forwarded', to_phone_number: '+33600000025' });
    const onClose = jest.fn();
    const onDone = jest.fn();
    await render(<ForwardSheet message={msg()} conversationId="c1" client={client} onClose={onClose} onDone={onDone} />);

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Search contacts'), 'Sof');
    });
    await screen.findByText('Sofia');
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send to Sofia'));
    });

    await waitFor(() => expect(forwardMessage).toHaveBeenCalledWith(client, 'c1', 'm1', '+33600000025'));
    expect(screen.getByText('Sent')).toBeTruthy();
    expect(onDone).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // A second tap on a Sent target does not re-forward.
    (forwardMessage as jest.Mock).mockClear();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Sent to Sofia'));
    });
    expect(forwardMessage).not.toHaveBeenCalled();
  });

  it('offers a typed E.164 number as its own target row', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([]);
    (forwardMessage as jest.Mock).mockResolvedValue({ status: 'forwarded', to_phone_number: '+33611223344' });
    await render(<ForwardSheet message={msg()} conversationId="c1" client={client} onClose={jest.fn()} onDone={jest.fn()} />);

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Search contacts'), '+33611223344');
    });
    await act(async () => {
      fireEvent.press(await screen.findByLabelText('Send to +33611223344'));
    });

    await waitFor(() => expect(forwardMessage).toHaveBeenCalledWith(client, 'c1', 'm1', '+33611223344'));
    expect(screen.getByText('Sent')).toBeTruthy();
  });

  it('shows the error line when a forward fails', async () => {
    (searchCustomers as jest.Mock).mockResolvedValue([]);
    (forwardMessage as jest.Mock).mockRejectedValue(new Error('boom'));
    await render(<ForwardSheet message={msg()} conversationId="c1" client={client} onClose={jest.fn()} onDone={jest.fn()} />);

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('Search contacts'), '+33611223344');
    });
    await act(async () => {
      fireEvent.press(await screen.findByLabelText('Send to +33611223344'));
    });

    await waitFor(() => expect(screen.getByText('Could not forward. Check the number and try again.')).toBeTruthy());
  });
});
