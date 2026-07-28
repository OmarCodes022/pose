import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ApiClient } from '../../api/client';
import { resumeConversation, takeoverConversation } from '../../api/takeover';
import { AiStatusBar } from './AiStatusBar';

jest.mock('../../api/takeover');

const client = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() } as unknown as ApiClient;
const onChanged = jest.fn();

beforeEach(() => jest.clearAllMocks());

describe('AiStatusBar', () => {
  it('shows the sage auto state with Take over, which calls the takeover endpoint', async () => {
    (takeoverConversation as jest.Mock).mockResolvedValue({ ai_status: 'manual' });
    await render(<AiStatusBar conversationId="c1" aiStatus="auto" globallyPaused={false} blocked={false} client={client} onChanged={onChanged} />);

    expect(screen.getByText('AI is replying')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText('Take over'));
    });
    await waitFor(() => expect(takeoverConversation).toHaveBeenCalledWith(client, 'c1'));
    expect(onChanged).toHaveBeenCalled();
  });

  it('shows the amber paused state with no buttons', async () => {
    await render(<AiStatusBar conversationId="c1" aiStatus="paused" globallyPaused={false} blocked={false} client={client} onChanged={onChanged} />);

    expect(screen.getByText('AI paused · awaiting your approval')).toBeTruthy();
    expect(screen.queryByText('Take over')).toBeNull();
    expect(screen.queryByText('Resume AI')).toBeNull();
  });

  it('shows the blue manual state with Resume AI, which calls the resume endpoint', async () => {
    (resumeConversation as jest.Mock).mockResolvedValue({ ai_status: 'auto' });
    await render(<AiStatusBar conversationId="c1" aiStatus="manual" globallyPaused={false} blocked={false} client={client} onChanged={onChanged} />);

    expect(screen.getByText('You’ve taken over')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText('Resume AI'));
    });
    await waitFor(() => expect(resumeConversation).toHaveBeenCalledWith(client, 'c1'));
  });

  it('shows the danger blocked state with no buttons, trumping the per-conversation status', async () => {
    await render(<AiStatusBar conversationId="c1" aiStatus="auto" globallyPaused={false} blocked client={client} onChanged={onChanged} />);

    expect(screen.getByText('AI unavailable · you reply manually')).toBeTruthy();
    expect(screen.queryByText('Take over')).toBeNull();
  });

  it('shows the kill-switch state with no buttons when the AI is globally paused', async () => {
    await render(<AiStatusBar conversationId="c1" aiStatus="auto" globallyPaused blocked={false} client={client} onChanged={onChanged} />);

    expect(screen.getByText('AI off · kill switch on')).toBeTruthy();
    expect(screen.queryByText('Take over')).toBeNull();
  });
});
