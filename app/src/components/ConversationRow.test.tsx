import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ConversationSummary } from '../api/conversations';
import { ConversationRow, relativeRowTime } from './ConversationRow';

// 2026-07-27 is a Monday.
const NOW = new Date('2026-07-27T14:35:00');

function summary(overrides: Partial<ConversationSummary> = {}): ConversationSummary {
  return {
    conversation_id: 'c1',
    customer_name: 'Jamal B.',
    last_message_preview: 'Je confirme pour 15h',
    last_message_at: null,
    unread_count: 0,
    ai_status: 'auto',
    ...overrides,
  };
}

function renderRow(
  props: Partial<Parameters<typeof ConversationRow>[0]> = {},
  item: Partial<ConversationSummary> = {},
) {
  return render(
    <ConversationRow
      item={summary(item)}
      aiStatus="auto"
      unreadOn={false}
      pinned={false}
      muted={false}
      needsYou={false}
      onPress={() => {}}
      {...props}
    />,
  );
}

describe('relativeRowTime', () => {
  it('maps the prototype relTime cases: now / N min / N h / Yesterday / weekday', () => {
    expect(relativeRowTime(null, NOW)).toBe('');
    expect(relativeRowTime('not-a-date', NOW)).toBe('');
    expect(relativeRowTime('2026-07-27T14:34:30', NOW)).toBe('now');
    expect(relativeRowTime('2026-07-27T14:30:00', NOW)).toBe('5 min');
    expect(relativeRowTime('2026-07-27T12:35:00', NOW)).toBe('2 h');
    expect(relativeRowTime('2026-07-26T20:00:00', NOW)).toBe('Yesterday');
    expect(relativeRowTime('2026-07-24T09:00:00', NOW)).toBe('Friday');
    expect(relativeRowTime('2026-07-22T09:00:00', NOW)).toBe('Wednesday');
  });
});

describe('ConversationRow', () => {
  it('shows the pin marker and mute icon when flagged', async () => {
    await renderRow({ pinned: true, muted: true });
    expect(screen.getByTestId('pin-marker-c1')).toBeTruthy();
    expect(screen.getByTestId('mute-marker-c1')).toBeTruthy();
  });

  it('hides the pin marker and mute icon when not flagged', async () => {
    await renderRow();
    expect(screen.queryByTestId('pin-marker-c1')).toBeNull();
    expect(screen.queryByTestId('mute-marker-c1')).toBeNull();
  });

  it('shows the APPROVE tag when the row needs the provider', async () => {
    await renderRow({ needsYou: true });
    expect(screen.getByText('Approve')).toBeTruthy();
  });

  it('renders a sage unread badge', async () => {
    await renderRow({ unreadOn: true }, { unread_count: 2 });
    expect(screen.getByTestId('unread-badge-c1')).toHaveStyle({ backgroundColor: '#A8C6A0' });
  });

  it('greys the unread badge to s2 when muted', async () => {
    await renderRow({ unreadOn: true, muted: true }, { unread_count: 2 });
    expect(screen.getByTestId('unread-badge-c1')).toHaveStyle({ backgroundColor: '#2C2820' });
  });

  it('hides the badge when the unread override marks the row read', async () => {
    await renderRow({ unreadOn: false }, { unread_count: 2 });
    expect(screen.queryByTestId('unread-badge-c1')).toBeNull();
    expect(screen.queryByText('2')).toBeNull();
  });

  it('shows the sage dot for a manually-flagged-unread row with no unread count', async () => {
    await renderRow({ unreadOn: true }, { unread_count: 0 });
    expect(screen.getByTestId('unread-dot-c1')).toBeTruthy();
    expect(screen.queryByTestId('unread-badge-c1')).toBeNull();
  });

  it('fires onPress when the row is tapped', async () => {
    const onPress = jest.fn();
    await renderRow({ onPress });
    fireEvent.press(screen.getByTestId('conversation-c1'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
