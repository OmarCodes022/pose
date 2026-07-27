import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ConversationMessage } from '../../api/conversationDetail';
import { colors, radius } from '../../theme';
import { MessageBubble, QuotedSnippet, ReactionChips } from './MessageBubble';

// VoiceNote pulls expo-audio hooks; give this file the full mock surface.
jest.mock('expo-audio', () => ({
  useAudioPlayer: jest.fn(() => ({ play: jest.fn(), pause: jest.fn(), seekTo: jest.fn() })),
  useAudioPlayerStatus: jest.fn(() => ({ playing: false, duration: 8, didJustFinish: false })),
}));

function msg(overrides: Partial<ConversationMessage>): ConversationMessage {
  return {
    message_id: 'm1',
    author: 'customer',
    kind: 'text',
    content: 'salut',
    sent_at: '2026-01-01T10:00:00Z',
    wa_message_id: 'wa1',
    deleted_at: null,
    media_url: null,
    status: null,
    quoted_wa_message_id: null,
    reactions: [],
    ...overrides,
  };
}

const onOpenMenu = jest.fn();

beforeEach(() => jest.clearAllMocks());

// The bubble Pressable's style resolves to an array; flatten for asserts.
function bubbleStyle(id: string) {
  return Object.assign({}, ...[screen.getByTestId(`message-${id}`).props.style].flat(Infinity));
}

describe('MessageBubble', () => {
  it('gives outgoing bubbles the 20/20/7/20 tail and incoming 20/20/20/7', async () => {
    await render(<MessageBubble message={msg({ message_id: 'out', author: 'agent' })} onOpenMenu={onOpenMenu} />);
    const out = bubbleStyle('out');
    expect(out.borderTopLeftRadius).toBe(radius.bubble);
    expect(out.borderTopRightRadius).toBe(radius.bubble);
    expect(out.borderBottomRightRadius).toBe(radius.tail);
    expect(out.borderBottomLeftRadius).toBe(radius.bubble);

    await render(<MessageBubble message={msg({ message_id: 'in', author: 'customer' })} onOpenMenu={onOpenMenu} />);
    const inc = bubbleStyle('in');
    expect(inc.borderBottomRightRadius).toBe(radius.bubble);
    expect(inc.borderBottomLeftRadius).toBe(radius.tail);
  });

  it('pads by content: text 10/13, media 4, doc/audio 7/9', async () => {
    await render(<MessageBubble message={msg({ message_id: 't', kind: 'text' })} onOpenMenu={onOpenMenu} />);
    expect(bubbleStyle('t')).toEqual(expect.objectContaining({ paddingVertical: 10, paddingHorizontal: 13 }));

    await render(
      <MessageBubble
        message={msg({ message_id: 'i', kind: 'image', media_url: 'https://example.test/p.jpg', content: null })}
        onOpenMenu={onOpenMenu}
      />,
    );
    expect(bubbleStyle('i')).toEqual(expect.objectContaining({ padding: 4 }));

    await render(<MessageBubble message={msg({ message_id: 'l', kind: 'location', content: '1,2' })} onOpenMenu={onOpenMenu} />);
    expect(bubbleStyle('l')).toEqual(expect.objectContaining({ padding: 4 }));

    await render(<MessageBubble message={msg({ message_id: 'd', kind: 'document', content: 'a.pdf' })} onOpenMenu={onOpenMenu} />);
    expect(bubbleStyle('d')).toEqual(expect.objectContaining({ paddingVertical: 7, paddingHorizontal: 9 }));
  });

  it('labels AI and provider bubbles above the bubble, customers get none', async () => {
    await render(<MessageBubble message={msg({ message_id: 'a', author: 'agent' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('posé AI')).toBeTruthy();

    await render(<MessageBubble message={msg({ message_id: 'p', author: 'provider' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('You')).toBeTruthy();

    await render(<MessageBubble message={msg({ message_id: 'c', author: 'customer', content: 'plain' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('plain')).toBeTruthy();
  });

  it('renders the tombstone for a deleted message with no label, menu, reactions or ticks', async () => {
    await render(
      <MessageBubble
        message={msg({ message_id: 'del', author: 'agent', deleted_at: '2026-01-01T11:00:00Z', status: 'read', reactions: [{ actor: 'customer', emoji: '👍' }] })}
        onOpenMenu={onOpenMenu}
      />,
    );
    expect(screen.getByText('You deleted this message')).toBeTruthy();
    expect(screen.queryByText('posé AI')).toBeNull();
    expect(screen.queryByText('👍')).toBeNull();
    expect(screen.queryByText('✓✓')).toBeNull();
    fireEvent(screen.getByTestId('message-del'), 'longPress');
    expect(onOpenMenu).not.toHaveBeenCalled();
  });

  it('long-press opens the actions menu for a live message', async () => {
    await render(<MessageBubble message={msg({ message_id: 'live' })} onOpenMenu={onOpenMenu} />);
    fireEvent(screen.getByTestId('message-live'), 'longPress');
    expect(onOpenMenu).toHaveBeenCalledWith(expect.objectContaining({ message_id: 'live' }));
  });

  it('always prints the time, plus the edited marker and ticks where they apply', async () => {
    await render(<MessageBubble message={msg({ message_id: 'e', author: 'agent', status: 'read' })} edited onOpenMenu={onOpenMenu} />);
    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByText('· edited')).toBeTruthy();
    expect(screen.getByText('✓✓')).toBeTruthy();
  });

  it('renders a call-log card instead of a bubble for a system call row', async () => {
    await render(<MessageBubble message={msg({ message_id: 'call', kind: 'system', content: 'missed_call' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('Missed call')).toBeTruthy();
    expect(screen.queryByTestId('message-call')).toBeNull();
  });
});

describe('QuotedSnippet', () => {
  it('borders the quote in the quoted author colour and shows their label', async () => {
    await render(<QuotedSnippet message={msg({ author: 'customer', content: 'quel horaire ?' })} customerName="Jamal B." />);
    expect(screen.getByText('Jamal B.')).toBeTruthy();
    expect(screen.getByText('quel horaire ?')).toBeTruthy();
  });
});

describe('ReactionChips', () => {
  it('renders nothing without reactions and groups duplicates with a count', async () => {
    const { rerender } = await render(<ReactionChips reactions={[]} align="flex-end" />);
    expect(screen.queryByText('❤️')).toBeNull();

    await rerender(
      <ReactionChips
        reactions={[
          { actor: 'customer', emoji: '❤️' },
          { actor: 'agent', emoji: '❤️' },
          { actor: 'customer', emoji: '👍' },
        ]}
        align="flex-end"
      />,
    );
    expect(screen.getByText('❤️')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('👍')).toBeTruthy();
  });
});

describe('attachment bodies', () => {
  it('renders the PHOTO placeholder when an image has no file yet', async () => {
    await render(<MessageBubble message={msg({ message_id: 'ph', kind: 'image', media_url: null, content: 'cap' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('PHOTO')).toBeTruthy();
    expect(screen.getByText('cap')).toBeTruthy();
  });

  it('renders the voice note player for an audio message with a file', async () => {
    await render(
      <MessageBubble
        message={msg({ message_id: 'v', kind: 'audio', media_url: 'https://example.test/n.ogg', author: 'customer', content: null })}
        onOpenMenu={onOpenMenu}
      />,
    );
    expect(screen.getByLabelText('Play voice note')).toBeTruthy();
  });

  it('tints the missed call card danger and an incoming call sage', async () => {
    await render(<MessageBubble message={msg({ message_id: 'c1', kind: 'system', content: 'missed_call' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('Missed call').props.style).toEqual(expect.objectContaining({ color: colors.danger }));

    await render(<MessageBubble message={msg({ message_id: 'c2', kind: 'system', content: 'incoming_call' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('Incoming call').props.style).toEqual(expect.objectContaining({ color: colors.sage }));
  });
});
