import { render, screen, waitFor } from '@testing-library/react-native';
import App from './App';

describe('App', () => {
  it('shows the login screen when signed out', async () => {
    await render(<App />);
    await waitFor(() => expect(screen.getByText('Continue with Google')).toBeTruthy());
  });
});
