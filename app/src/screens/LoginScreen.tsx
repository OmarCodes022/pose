import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { Button, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { cognitoConfig, discovery } from '../auth/cognitoConfig';

// Required once per app so the browser-based auth session resolves
// back into the app rather than leaving a dangling browser tab.
WebBrowser.maybeCompleteAuthSession();

const redirectUri = AuthSession.makeRedirectUri({ scheme: 'rdv', path: 'redirect' });

export function LoginScreen() {
  const { completeSignIn } = useAuth();
  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: cognitoConfig.clientId,
      scopes: ['openid', 'email', 'profile'],
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
    },
    discovery,
  );

  useEffect(() => {
    if (response?.type !== 'success' || !request) return;

    AuthSession.exchangeCodeAsync(
      {
        clientId: cognitoConfig.clientId,
        code: response.params.code,
        redirectUri,
        extraParams: { code_verifier: request.codeVerifier ?? '' },
      },
      discovery,
    ).then((tokenResponse) => {
      void completeSignIn({
        accessToken: tokenResponse.accessToken,
        idToken: tokenResponse.idToken ?? '',
        refreshToken: tokenResponse.refreshToken ?? '',
        expiresInSeconds: tokenResponse.expiresIn ?? 3600,
      });
    });
  }, [response, request, completeSignIn]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>AI Receptionist</Text>
      <Text style={styles.subtitle}>Sign in to manage your conversations</Text>
      <Button title="Log in" disabled={!request} onPress={() => promptAsync()} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    color: '#666666',
    marginBottom: 8,
  },
});
