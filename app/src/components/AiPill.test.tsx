import { fireEvent, render, screen } from '@testing-library/react-native';
import { AiPill } from './AiPill';

describe('AiPill', () => {
  it('renders its label', async () => {
    await render(<AiPill on label="AI on" onPress={() => {}} />);
    expect(screen.getByText('AI on')).toBeTruthy();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<AiPill on={false} label="AI paused" onPress={onPress} testID="pill" />);
    fireEvent.press(screen.getByTestId('pill'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', async () => {
    const onPress = jest.fn();
    await render(<AiPill on label="AI on" onPress={onPress} disabled testID="pill" />);
    fireEvent.press(screen.getByTestId('pill'));
    expect(onPress).not.toHaveBeenCalled();
  });
});
