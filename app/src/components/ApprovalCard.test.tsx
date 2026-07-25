import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { PendingDraft } from '../api/conversationDetail';
import { approveDraft, proposeDraft, regenerateDraft, rejectDraft, sendDraft } from '../api/draftActions';
import { useApiClient } from '../api/useApiClient';
import { ApprovalCard } from './ApprovalCard';

jest.mock('../api/draftActions');
jest.mock('../api/useApiClient');

const onActionComplete = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(), post: jest.fn() });
});

function pendingDecisionDraft(overrides: Partial<PendingDraft> = {}): PendingDraft {
  return {
    draft_id: 'd1',
    purpose: 'confirm_approve',
    path_chosen: null,
    booking_id: 'b1',
    text: 'We can confirm your appointment for Monday at 3pm.',
    ...overrides,
  };
}

describe('ApprovalCard - state A (pending decision)', () => {
  it('renders Approve/Reject/Propose buttons and not an editable text field', async () => {
    await render(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.getByText('Approve')).toBeTruthy();
    expect(screen.getByText('Reject')).toBeTruthy();
    expect(screen.getByText('Propose another time')).toBeTruthy();
    expect(screen.queryByDisplayValue(pendingDecisionDraft().text)).toBeNull();
  });

  it('renders the customer-says block with the name and message when provided', async () => {
    await render(
      <ApprovalCard
        conversationId="c1"
        draft={pendingDecisionDraft()}
        customerMessage="I confirm for 3pm"
        customerName="Jamal B."
        onActionComplete={onActionComplete}
      />,
    );

    expect(screen.getByText('Jamal B. wrote')).toBeTruthy();
    expect(screen.getByText('I confirm for 3pm')).toBeTruthy();
  });

  it('omits the customer-says block when no customer message is passed', async () => {
    await render(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.queryByText(/wrote$/)).toBeNull();
  });

  it('tapping Approve calls approveDraft with the right arguments and then onActionComplete', async () => {
    (approveDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'approve' });
    await render(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await act(async () => {
      fireEvent.press(screen.getByText('Approve'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(approveDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1');
  });

  it('tapping Reject calls rejectDraft correctly', async () => {
    (rejectDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'reject' });
    await render(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    await act(async () => {
      fireEvent.press(screen.getByText('Reject'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(rejectDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1');
  });

  it('tapping Propose new time reveals the datetime input and Send proposal calls proposeDraft with the typed value', async () => {
    (proposeDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'propose' });
    await render(<ApprovalCard conversationId="c1" draft={pendingDecisionDraft()} onActionComplete={onActionComplete} />);

    expect(screen.queryByPlaceholderText('New time, e.g. today 16:30')).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Propose another time'));
    });

    const input = screen.getByPlaceholderText('New time, e.g. today 16:30');
    await act(async () => {
      fireEvent.changeText(input, '2026-02-01T10:00:00Z');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Send'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(proposeDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd1', 'b1', '2026-02-01T10:00:00Z');
  });
});

describe('ApprovalCard - state B (path already chosen)', () => {
  function chosenDraft(overrides: Partial<PendingDraft> = {}): PendingDraft {
    return {
      draft_id: 'd2',
      purpose: 'confirm_approve',
      path_chosen: 'approve',
      booking_id: 'b1',
      text: 'Your appointment is confirmed for Monday at 3pm.',
      ...overrides,
    };
  }

  it('renders an editable text field pre-filled with draft.text and not the decision buttons', async () => {
    await render(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    expect(screen.getByDisplayValue(chosenDraft().text)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.queryByText('Reject')).toBeNull();
  });

  it('editing the text field then tapping Send calls sendDraft with the edited text', async () => {
    (sendDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'send' });
    await render(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    const input = screen.getByDisplayValue(chosenDraft().text);
    await act(async () => {
      fireEvent.changeText(input, 'Edited reply text.');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Send reply'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(sendDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd2', 'Edited reply text.');
  });

  it('tapping Regenerate with a typed instruction calls regenerateDraft with that instruction', async () => {
    (regenerateDraft as jest.Mock).mockResolvedValue({ status: 'ok', action: 'regenerate' });
    await render(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    const instructionInput = screen.getByPlaceholderText('Tell the AI how to adjust…');
    await act(async () => {
      fireEvent.changeText(instructionInput, 'Make it shorter.');
    });

    await act(async () => {
      fireEvent.press(screen.getByText('Regenerate'));
    });

    await waitFor(() => expect(onActionComplete).toHaveBeenCalled());
    expect(regenerateDraft).toHaveBeenCalledWith(expect.anything(), 'c1', 'd2', 'Make it shorter.');
  });

  it('shows an error message and does not call onActionComplete when the action promise rejects', async () => {
    (sendDraft as jest.Mock).mockRejectedValue(new Error('network error'));
    await render(<ApprovalCard conversationId="c1" draft={chosenDraft()} onActionComplete={onActionComplete} />);

    await act(async () => {
      fireEvent.press(screen.getByText('Send reply'));
    });

    await waitFor(() => expect(screen.getByText('Could not complete this action. Try again.')).toBeTruthy());
    expect(onActionComplete).not.toHaveBeenCalled();
  });

  it('renders state B for a language_gate draft with no booking_id and no path_chosen', async () => {
    const draft = chosenDraft({
      purpose: 'language_gate',
      path_chosen: null,
      booking_id: null,
      text: 'Please confirm your preferred language.',
    });
    await render(<ApprovalCard conversationId="c1" draft={draft} onActionComplete={onActionComplete} />);

    expect(screen.getByDisplayValue(draft.text)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.getByText('Send reply')).toBeTruthy();
  });
});
