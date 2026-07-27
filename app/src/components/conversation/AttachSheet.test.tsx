import { fireEvent, render, screen } from '@testing-library/react-native';
import { AttachSheet } from './AttachSheet';

describe('AttachSheet', () => {
  it('offers the four design options and reports the picked kind', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await render(<AttachSheet onClose={onClose} onPick={onPick} />);

    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Camera')).toBeTruthy();
    expect(screen.getByText('Document')).toBeTruthy();
    expect(screen.getByText('Location')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Camera'));
    expect(onClose).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith('camera');
  });

  it('closes from the backdrop without picking anything', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await render(<AttachSheet onClose={onClose} onPick={onPick} />);

    fireEvent.press(screen.getByLabelText('Close attachments'));
    expect(onClose).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });
});
