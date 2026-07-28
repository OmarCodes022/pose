import { fireEvent, render, screen } from '@testing-library/react-native';
import { AiPill } from './AiPill';

describe('AiPill', () => {
  it('renders its label', async () => {
    await render(<AiPill state="on" label="AI on" onPress={() => {}} />);
    expect(screen.getByText('AI on')).toBeTruthy();
  });

  it('shows the ring halo in the on state', async () => {
    await render(<AiPill state="on" label="AI on" onPress={() => {}} />);
    expect(screen.getByTestId('ai-pill-ring')).toBeTruthy();
  });

  it('has no halo when paused', async () => {
    await render(<AiPill state="paused" label="AI paused" onPress={() => {}} />);
    expect(screen.queryByTestId('ai-pill-ring')).toBeNull();
  });

  it('has no halo when unavailable', async () => {
    await render(<AiPill state="unavailable" label="AI unavailable" onPress={() => {}} />);
    expect(screen.queryByTestId('ai-pill-ring')).toBeNull();
  });

  it('tints the paused state amber', async () => {
    await render(<AiPill state="paused" label="AI paused" onPress={() => {}} />);
    expect(screen.getByText('AI paused')).toHaveStyle({ color: '#E2C08A' });
  });

  it('tints the unavailable state danger', async () => {
    await render(<AiPill state="unavailable" label="AI unavailable" onPress={() => {}} />);
    expect(screen.getByText('AI unavailable')).toHaveStyle({ color: '#E58F82' });
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<AiPill state="paused" label="AI paused" onPress={onPress} testID="pill" />);
    fireEvent.press(screen.getByTestId('pill'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', async () => {
    const onPress = jest.fn();
    await render(<AiPill state="on" label="AI on" onPress={onPress} disabled testID="pill" />);
    fireEvent.press(screen.getByTestId('pill'));
    expect(onPress).not.toHaveBeenCalled();
  });
});
