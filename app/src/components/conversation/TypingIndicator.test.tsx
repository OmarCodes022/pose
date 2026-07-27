import { render, screen } from '@testing-library/react-native';
import { TypingIndicator } from './TypingIndicator';

describe('TypingIndicator', () => {
  it('attributes the bubble to posé AI with the writing caption', async () => {
    await render(<TypingIndicator />);
    expect(screen.getByText('posé AI')).toBeTruthy();
    expect(screen.getByText('writing a reply…')).toBeTruthy();
  });
});
