import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { cognitoConfig } from './cognitoConfig';
import { createCognitoTokenRefreshClient, RefreshRejectedError, type TokenRefreshClient } from './refreshTokens';
import { computeExpiresAt, msUntilRefresh, needsRefresh } from './tokenExpiry';
import { clearTokens, loadTokens, saveTokens, type TokenSet } from './tokenStorage';

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut';

export interface SignInResult {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

interface AuthContextValue {
  status: AuthStatus;
  // REST calls use idToken - API Gateway's native COGNITO_USER_POOLS
  // authorizer validates the aud claim, which only ID tokens carry
  // (access tokens have client_id/scope instead, and are rejected
  // outright - confirmed by hand against the real deployed API).
  // accessToken is kept for the one place that still needs it:
  // useWebSocketUpdates' $connect handshake, whose api-side handler
  // verifies it via a real cognito-idp:GetUser call, which only
  // accepts access tokens.
  accessToken: string | null;
  idToken: string | null;
  completeSignIn: (result: SignInResult) => Promise<void>;
  signOut: () => Promise<void>;
}

// Injectable so tests exercise the real state machine against fakes,
// rather than needing to mock expo-secure-store / fetch globally.
export interface AuthDeps {
  loadTokens: () => Promise<TokenSet | null>;
  saveTokens: (tokens: TokenSet) => Promise<void>;
  clearTokens: () => Promise<void>;
  refreshClient: TokenRefreshClient;
}

function defaultDeps(): AuthDeps {
  return {
    loadTokens,
    saveTokens,
    clearTokens,
    refreshClient: createCognitoTokenRefreshClient(cognitoConfig.domain, cognitoConfig.clientId),
  };
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children, deps }: { children: ReactNode; deps?: AuthDeps }) {
  const resolvedDeps = useMemo(() => deps ?? defaultDeps(), [deps]);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [tokens, setTokens] = useState<TokenSet | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function restore() {
      const stored = await resolvedDeps.loadTokens();
      if (cancelled) return;

      if (!stored) {
        setStatus('signedOut');
        return;
      }

      if (!needsRefresh(stored.expiresAt)) {
        setTokens(stored);
        setStatus('signedIn');
        return;
      }

      try {
        const refreshed = await resolvedDeps.refreshClient.refresh(stored.refreshToken);
        if (cancelled) return;
        const next: TokenSet = {
          accessToken: refreshed.accessToken,
          idToken: refreshed.idToken,
          refreshToken: stored.refreshToken,
          expiresAt: computeExpiresAt(refreshed.expiresInSeconds),
        };
        await resolvedDeps.saveTokens(next);
        if (cancelled) return;
        setTokens(next);
        setStatus('signedIn');
      } catch (error) {
        if (cancelled) return;
        if (!(error instanceof RefreshRejectedError)) {
          // Could not reach Cognito (offline, cold start before the network
          // is up, a 5xx). The stored refresh token is good for 30 days, so
          // keep the session: the proactive timer and the foreground
          // listener below will retry. Signing out here is what silently
          // logged the owner out after a restart.
          setTokens(stored);
          setStatus('signedIn');
          return;
        }
        await resolvedDeps.clearTokens();
        if (cancelled) return;
        setStatus('signedOut');
      }
    }

    void restore();
    return () => {
      cancelled = true;
    };
  }, [resolvedDeps]);

  // Refresh against a given refresh token and swap in the new tokens.
  // Shared by the proactive timer and the foreground listener below.
  // Only a refusal from Cognito ends the session; a network failure
  // leaves it alone, because the next timer tick or foreground event
  // will try again and the refresh token stays valid for 30 days.
  const refreshWith = useCallback(
    async (refreshToken: string) => {
      try {
        const refreshed = await resolvedDeps.refreshClient.refresh(refreshToken);
        const next: TokenSet = {
          accessToken: refreshed.accessToken,
          idToken: refreshed.idToken,
          refreshToken,
          expiresAt: computeExpiresAt(refreshed.expiresInSeconds),
        };
        await resolvedDeps.saveTokens(next);
        setTokens(next);
        setStatus('signedIn');
      } catch (error) {
        if (!(error instanceof RefreshRejectedError)) return; // transient: keep the session, retry later
        await resolvedDeps.clearTokens();
        setTokens(null);
        setStatus('signedOut');
      }
    },
    [resolvedDeps],
  );

  // Proactively refresh a live session before it expires. Cognito ID
  // tokens last ~1h; without this the app would sit on an expired token
  // while foregrounded and every REST call would 401 ("Could not load
  // your account") until a full restart. Reschedules itself whenever
  // tokens change (each refresh sets a new expiry).
  useEffect(() => {
    if (status !== 'signedIn' || !tokens) return;
    const timer = setTimeout(() => {
      void refreshWith(tokens.refreshToken);
    }, msUntilRefresh(tokens.expiresAt));
    return () => clearTimeout(timer);
  }, [status, tokens, refreshWith]);

  // Timers do not fire while the app is backgrounded/suspended, so on
  // return to foreground refresh immediately if the token is at or past
  // its refresh margin - covers a token that expired while the app was
  // away, which the scheduled timer above would have slept through.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && status === 'signedIn' && tokens && needsRefresh(tokens.expiresAt)) {
        void refreshWith(tokens.refreshToken);
      }
    });
    return () => subscription.remove();
  }, [status, tokens, refreshWith]);

  const completeSignIn = useCallback(
    async (result: SignInResult) => {
      const next: TokenSet = {
        accessToken: result.accessToken,
        idToken: result.idToken,
        refreshToken: result.refreshToken,
        expiresAt: computeExpiresAt(result.expiresInSeconds),
      };
      await resolvedDeps.saveTokens(next);
      setTokens(next);
      setStatus('signedIn');
    },
    [resolvedDeps],
  );

  const signOut = useCallback(async () => {
    await resolvedDeps.clearTokens();
    setTokens(null);
    setStatus('signedOut');
  }, [resolvedDeps]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, accessToken: tokens?.accessToken ?? null, idToken: tokens?.idToken ?? null, completeSignIn, signOut }),
    [status, tokens, completeSignIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
