import { fireEvent, render, screen } from '@testing-library/react-native';
import { ApprovalBanner } from './ApprovalBanner';

describe('ApprovalBanner', () => {
  it('renders the count and label', async () => {
    await render(<ApprovalBanner count={2} label="2 awaiting your approval" onPress={() => {}} />);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('2 awaiting your approval')).toBeTruthy();
  });

  it('shows a chevron when inactive', async () => {
    await render(<ApprovalBanner count={1} label="x" onPress={() => {}} />);
    expect(screen.getByText('›')).toBeTruthy();
  });

  it('shows a check when active', async () => {
    await render(<ApprovalBanner count={1} label="x" active onPress={() => {}} />);
    expect(screen.getByText('✓')).toBeTruthy();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<ApprovalBanner count={1} label="x" onPress={onPress} testID="banner" />);
    fireEvent.press(screen.getByTestId('banner'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
