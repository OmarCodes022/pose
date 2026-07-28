import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import i18n from '../i18n';
import fr from '../i18n/fr.json';
import { LoginScreen } from './LoginScreen';

// The screen needs completeSignIn from auth and a request object from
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

const Stack = createNativeStackNavigator();

function SignInMarker() {
  return <Text>signin-screen</Text>;
}

// Login lives in the auth stack ("Continue with email" pushes SignIn), so
// tests render it inside a stack with a marker SignIn route.
function renderLogin() {
  return render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="SignIn" component={SignInMarker} />
      </Stack.Navigator>
    </NavigationContainer>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('LoginScreen', () => {
  it('renders the posé wordmark, the welcome copy, and both sign-in actions', async () => {
    await renderLogin();

    expect(screen.getByText('posé')).toBeTruthy();
    expect(screen.getByText('Your inbox, quietly handled')).toBeTruthy();
    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.getByText('Continue with email')).toBeTruthy();
    expect(screen.getByText('By continuing you agree to the Terms & Privacy Policy.')).toBeTruthy();
  });

  it('starts the hosted-UI auth flow when Continue with Google is pressed', async () => {
    await renderLogin();

    fireEvent.press(screen.getByText('Continue with Google'));
    expect(mockPromptAsync).toHaveBeenCalled();
  });

  it('routes Continue with email to the Sign-in screen instead of the hosted UI', async () => {
    await renderLogin();

    fireEvent.press(screen.getByText('Continue with email'));
    expect(await screen.findByText('signin-screen')).toBeTruthy();
    expect(mockPromptAsync).not.toHaveBeenCalled();
  });

  it('renders the fr bundle with no English fallback when the app language is French', async () => {
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    try {
      await renderLogin();
      expect(screen.getByText(fr.login_welcome)).toBeTruthy();
      expect(screen.getByText(fr.login_google)).toBeTruthy();
      expect(screen.queryByText('Your inbox, quietly handled')).toBeNull();
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});
