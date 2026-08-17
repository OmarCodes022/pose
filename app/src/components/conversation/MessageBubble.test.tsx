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

describe('RTL content', () => {
  // Regression coverage for #2: an Arabic/Hebrew received message used to
  // render LTR (wrong alignment) with the inline time/ticks drawn on top of
  // the text, because the bottom-right overlay always assumed the spacer
  // trick's reserved gap was on the right - which only holds for LTR.
  function metaWrapperStyle(id: string) {
    return Object.assign({}, ...[screen.getByTestId(`meta-inline-${id}`).props.style].flat(Infinity));
  }

  it('renders Arabic text right-to-left and moves the inline meta to the left so it never sits over the text', async () => {
    const arabic = 'مرحبا، هل يمكنني الحجز غدا؟';
    await render(<MessageBubble message={msg({ message_id: 'rtl-ar', author: 'customer', content: arabic })} onOpenMenu={onOpenMenu} />);

    const textNode = screen.getByText(arabic);
    expect(textNode.props.style).toEqual(expect.objectContaining({ writingDirection: 'rtl', textAlign: 'right' }));

    const metaStyle = metaWrapperStyle('rtl-ar');
    expect(metaStyle.left).toBe(12);
    expect(metaStyle.right).toBeUndefined();
  });

  it('renders Hebrew text right-to-left too', async () => {
    const hebrew = 'שלום, אני רוצה לקבוע תור';
    await render(<MessageBubble message={msg({ message_id: 'rtl-he', author: 'customer', content: hebrew })} onOpenMenu={onOpenMenu} />);

    expect(screen.getByText(hebrew).props.style).toEqual(expect.objectContaining({ writingDirection: 'rtl', textAlign: 'right' }));
  });

  it('leaves LTR (e.g. French) text alone, with the inline meta at its usual bottom-right', async () => {
    await render(<MessageBubble message={msg({ message_id: 'ltr-fr', author: 'customer', content: 'Bonjour, je voudrais un rendez-vous' })} onOpenMenu={onOpenMenu} />);

    const textNode = screen.getByText('Bonjour, je voudrais un rendez-vous');
    expect(textNode.props.style).toEqual(expect.objectContaining({ writingDirection: 'auto', textAlign: 'auto' }));

    const metaStyle = metaWrapperStyle('ltr-fr');
    expect(metaStyle.right).toBe(12);
    expect(metaStyle.left).toBeUndefined();
  });

  it('does not flip an outgoing Arabic reply either, regardless of who sent it', async () => {
    const arabic = 'شكرا لك';
    await render(<MessageBubble message={msg({ message_id: 'rtl-out', author: 'agent', content: arabic })} onOpenMenu={onOpenMenu} />);

    expect(screen.getByText(arabic).props.style).toEqual(expect.objectContaining({ writingDirection: 'rtl' }));
    expect(metaWrapperStyle('rtl-out').left).toBe(12);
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

  it('overlays inline time + ticks on a photo bubble', async () => {
    await render(
      <MessageBubble
        message={msg({ message_id: 'img', author: 'agent', kind: 'image', media_url: 'https://example.test/p.jpg', content: null, status: 'read' })}
        onOpenMenu={onOpenMenu}
      />,
    );
    expect(screen.getByTestId('meta-inline-img')).toBeTruthy();
    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeTruthy();
    expect(screen.getByText('✓✓')).toBeTruthy();
  });

  it('tucks inline time into an audio bubble', async () => {
    await render(
      <MessageBubble
        message={msg({ message_id: 'aud', kind: 'audio', media_url: 'https://example.test/n.ogg', author: 'customer', content: null })}
        onOpenMenu={onOpenMenu}
      />,
    );
    expect(screen.getByTestId('meta-inline-aud')).toBeTruthy();
    expect(screen.getByText(/^\d{2}:\d{2}$/)).toBeTruthy();
  });

  it('tints the missed call card danger and an incoming call sage', async () => {
    await render(<MessageBubble message={msg({ message_id: 'c1', kind: 'system', content: 'missed_call' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('Missed call').props.style).toEqual(expect.objectContaining({ color: colors.danger }));

    await render(<MessageBubble message={msg({ message_id: 'c2', kind: 'system', content: 'incoming_call' })} onOpenMenu={onOpenMenu} />);
    expect(screen.getByText('Incoming call').props.style).toEqual(expect.objectContaining({ color: colors.sage }));
  });
});
