import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { useAuth } from './AuthContext';
import { cognitoConfig, discovery } from './cognitoConfig';

// The one real sign-in path today: Cognito Hosted UI via expo-auth-session
// (authorization code + PKCE), exchanged and handed to completeSignIn.
// Shared by the Welcome (Login) and Sign-in screens so both Google buttons
// run the identical flow.

// Required once per app so the browser-based auth session resolves back
// into the app rather than leaving a dangling browser tab.
WebBrowser.maybeCompleteAuthSession();

const redirectUri = AuthSession.makeRedirectUri({ scheme: 'rdv', path: 'redirect' });

export function useHostedUiSignIn(): { ready: boolean; prompt: () => void } {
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

  return { ready: Boolean(request), prompt: () => void promptAsync() };
}
