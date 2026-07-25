import { fireEvent, render, screen } from '@testing-library/react-native';
import { LoginScreen } from './LoginScreen';

// The screen only needs completeSignIn from auth and a request object from
// expo-auth-session; both are faked so the login UI renders and its actions
// are tappable without a real Cognito/PKCE round-trip.
// jest.mock factories are hoisted above imports, so any variable they close
// over must be prefixed `mock*` to be allowed out of scope.
const mockCompleteSignIn = jest.fn();
jest.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ completeSignIn: mockCompleteSignIn }),
}));

const mockPromptAsync = jest.fn();
jest.mock('expo-auth-session', () => {
  const actual = jest.requireActual('expo-auth-session');
  return {
    ...actual,
    makeRedirectUri: jest.fn(() => 'rdv://redirect'),
    useAuthRequest: () => [{ codeVerifier: 'v' }, null, mockPromptAsync],
  };
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('LoginScreen', () => {
  it('renders the posé wordmark, the welcome copy, and both sign-in actions', async () => {
    await render(<LoginScreen />);

    expect(screen.getByText('posé')).toBeTruthy();
    expect(screen.getByText('Your inbox, quietly handled')).toBeTruthy();
    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.getByText('Continue with email')).toBeTruthy();
  });

  it('starts the auth flow when a sign-in action is pressed', async () => {
    await render(<LoginScreen />);

    fireEvent.press(screen.getByText('Continue with Google'));
    expect(mockPromptAsync).toHaveBeenCalled();
  });
});
