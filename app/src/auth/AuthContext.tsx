import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cognitoConfig } from './cognitoConfig';
import { createCognitoTokenRefreshClient, type TokenRefreshClient } from './refreshTokens';
import { computeExpiresAt, needsRefresh } from './tokenExpiry';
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
      } catch {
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
