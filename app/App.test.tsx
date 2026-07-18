import { render, screen } from '@testing-library/react-native';
import App from './App';

describe('App', () => {
  it('renders the inbox tab by default', async () => {
    await render(<App />);
    expect(screen.getAllByText('Inbox').length).toBeGreaterThan(0);
  });
});
