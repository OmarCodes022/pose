import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createPasswordAuthClient, PasswordAuthError } from '../auth/passwordAuth';
import i18n from '../i18n';
import fr from '../i18n/fr.json';
import { SignInScreen } from './SignInScreen';

const mockCompleteSignIn = jest.fn();
jest.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ completeSignIn: mockCompleteSignIn }),
}));

// The Google button reuses the hosted-UI flow; fake the request plumbing
// like LoginScreen's tests do.
const mockPromptAsync = jest.fn();
jest.mock('expo-auth-session', () => {
  const actual = jest.requireActual('expo-auth-session');
  return {
    ...actual,
    makeRedirectUri: jest.fn(() => 'rdv://redirect'),
    useAuthRequest: () => [{ codeVerifier: 'v' }, null, mockPromptAsync],
  };
});

// The real Cognito USER_PASSWORD_AUTH call is faked per test.
jest.mock('../auth/passwordAuth', () => {
  const actual = jest.requireActual('../auth/passwordAuth');
  return { ...actual, createPasswordAuthClient: jest.fn() };
});

const mockPasswordSignIn = jest.fn();

const Stack = createNativeStackNavigator();

function renderSignIn() {
  return render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="SignIn" component={SignInScreen} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  (createPasswordAuthClient as jest.Mock).mockReturnValue({ signIn: mockPasswordSignIn });
});

describe('SignInScreen', () => {
  it('renders wordmark, title, subtitle, both fields, and the footer', async () => {
    await renderSignIn();

    expect(screen.getByText('posé')).toBeTruthy();
    expect(screen.getAllByText('Sign in').length).toBeGreaterThanOrEqual(2); // Spectral title + CTA
    expect(screen.getByText('Use the email you signed up with.')).toBeTruthy();
    expect(screen.getByPlaceholderText('lea@studiolea.fr')).toBeTruthy();
    expect(screen.getByPlaceholderText('Your password')).toBeTruthy();
    expect(screen.getByText('Forgot password?')).toBeTruthy();
    expect(screen.getByText('or')).toBeTruthy();
    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.getByText('New to posé?')).toBeTruthy();
    expect(screen.getByText('Create an account')).toBeTruthy();
  });

  it('configures the email field for email autofill and keyboard', async () => {
    await renderSignIn();

    const email = screen.getByPlaceholderText('lea@studiolea.fr');
    expect(email.props.keyboardType).toBe('email-address');
    expect(email.props.autoComplete).toBe('email');
  });

  it('hides the password by default and Show/Hide swaps secureTextEntry', async () => {
    await renderSignIn();

    const password = screen.getByPlaceholderText('Your password');
    expect(password.props.secureTextEntry).toBe(true);

    await act(async () => {
      fireEvent.press(screen.getByText('Show'));
    });
    expect(screen.getByPlaceholderText('Your password').props.secureTextEntry).toBe(false);
    expect(screen.getByText('Hide')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Hide'));
    });
    expect(screen.getByPlaceholderText('Your password').props.secureTextEntry).toBe(true);
  });

  it('shows the danger error card on an empty submit without calling Cognito', async () => {
    await renderSignIn();

    await act(async () => {
      fireEvent.press(screen.getByTestId('signin-submit'));
    });

    expect(screen.getByText('Enter your email and password to continue.')).toBeTruthy();
    expect(mockPasswordSignIn).not.toHaveBeenCalled();

    // Typing again clears the error, like the prototype's setSigninEmail.
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('lea@studiolea.fr'), 'lea@studiolea.fr');
    });
    expect(screen.queryByText('Enter your email and password to continue.')).toBeNull();
  });

  it('runs the real password flow and completes sign-in with its tokens', async () => {
    mockPasswordSignIn.mockResolvedValue({ accessToken: 'acc', idToken: 'id', refreshToken: 'ref', expiresInSeconds: 3600 });
    await renderSignIn();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('lea@studiolea.fr'), '  lea@studiolea.fr  ');
      fireEvent.changeText(screen.getByPlaceholderText('Your password'), 'hunter2');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('signin-submit'));
    });

    await waitFor(() => expect(mockPasswordSignIn).toHaveBeenCalledWith('lea@studiolea.fr', 'hunter2'));
    await waitFor(() =>
      expect(mockCompleteSignIn).toHaveBeenCalledWith({ accessToken: 'acc', idToken: 'id', refreshToken: 'ref', expiresInSeconds: 3600 }),
    );
  });

  it('surfaces a Cognito rejection in the danger card and never fakes success', async () => {
    mockPasswordSignIn.mockRejectedValue(
      new PasswordAuthError('InvalidParameterException', 'Password sign-in is not enabled for this account yet. Use Continue with Google.'),
    );
    await renderSignIn();

    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('lea@studiolea.fr'), 'lea@studiolea.fr');
      fireEvent.changeText(screen.getByPlaceholderText('Your password'), 'hunter2');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('signin-submit'));
    });

    expect(await screen.findByText('Password sign-in is not enabled for this account yet. Use Continue with Google.')).toBeTruthy();
    expect(mockCompleteSignIn).not.toHaveBeenCalled();
  });

  it('renders the forgot-password and create-account stubs disabled with a reason', async () => {
    await renderSignIn();

    expect(
      screen.getByText('Password reset and in-app account creation are not available yet - use Continue with Google.'),
    ).toBeTruthy();
  });

  it('starts the hosted-UI flow from the Google button', async () => {
    await renderSignIn();

    fireEvent.press(screen.getByText('Continue with Google'));
    expect(mockPromptAsync).toHaveBeenCalled();
  });

  it('renders the fr bundle with no English fallback when the app language is French', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    try {
      await renderSignIn();
      expect(screen.getByText(fr.signin_sub)).toBeTruthy();
      expect(screen.getByText(fr.app_signin_stub_note)).toBeTruthy();
      expect(screen.queryByText('Use the email you signed up with.')).toBeNull();
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});
