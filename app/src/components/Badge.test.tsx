import { render, screen } from '@testing-library/react-native';
import { Badge } from './Badge';

describe('Badge', () => {
  it('renders a numeric label', async () => {
    await render(<Badge label={3} />);
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('renders a string label', async () => {
    await render(<Badge label="9+" testID="b" />);
    expect(screen.getByText('9+')).toBeTruthy();
    expect(screen.getByTestId('b')).toBeTruthy();
  });
});
