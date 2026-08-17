import { fireEvent, render, screen } from '@testing-library/react-native';
import { Toast } from './Toast';

describe('Toast', () => {
  it('renders the message and the default Undo label', async () => {
    await render(<Toast msg="Conversation archived" onUndo={() => {}} />);
    expect(screen.getByText('Conversation archived')).toBeTruthy();
    expect(screen.getByText('Undo')).toBeTruthy();
  });

  it('calls onUndo when the undo button is pressed', async () => {
    const onUndo = jest.fn();
    await render(<Toast msg="Conversation archived" undoLabel="Undo" onUndo={onUndo} />);
    fireEvent.press(screen.getByText('Undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('renders no Undo action for an informational toast (onUndo omitted)', async () => {
    await render(<Toast msg="Booking created · AI paused" />);
    expect(screen.getByText('Booking created · AI paused')).toBeTruthy();
    expect(screen.queryByText('Undo')).toBeNull();
  });
});
