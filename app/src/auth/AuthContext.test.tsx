import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Button, Text, View } from 'react-native';
import { RefreshRejectedError, RefreshUnavailableError } from './refreshTokens';
import { AuthProvider, useAuth, type AuthDeps } from './AuthContext';
import type { TokenSet } from './tokenStorage';

function TestHarness() {
  const { status, accessToken, idToken, signOut, completeSignIn } = useAuth();
  return (
    <View>
      <Text testID="status">{status}</Text>
      <Text testID="token">{accessToken ?? 'none'}</Text>
      <Text testID="idToken">{idToken ?? 'none'}</Text>
      <Button title="sign out" onPress={() => void signOut()} />
      <Button
        title="sign in"
        onPress={() =>
          void completeSignIn({
            accessToken: 'fresh-access',
            idToken: 'fresh-id',
            refreshToken: 'fresh-refresh',
            expiresInSeconds: 3600,
          })
        }
      />
    </View>
  );
}

function makeDeps(overrides: Partial<AuthDeps> = {}): AuthDeps {
  return {
    loadTokens: jest.fn().mockResolvedValue(null),
    saveTokens: jest.fn().mockResolvedValue(undefined),
    clearTokens: jest.fn().mockResolvedValue(undefined),
    refreshClient: { refresh: jest.fn() },
    ...overrides,
  };
}

describe('AuthProvider', () => {
  it('starts signed out when nothing is stored', async () => {
    const deps = makeDeps();
    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedOut'));
  });

  it('restores a still-valid stored session without refreshing', async () => {
    const validTokens: TokenSet = {
      accessToken: 'stored-access',
      idToken: 'stored-id',
      refreshToken: 'stored-refresh',
      expiresAt: Date.now() + 3_600_000,
    };
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(validTokens) });

    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedIn'));
    expect(screen.getByTestId('token').props.children).toBe('stored-access');
    expect(screen.getByTestId('idToken').props.children).toBe('stored-id');
    expect(deps.refreshClient.refresh).not.toHaveBeenCalled();
  });

  it('refreshes an expiring stored session and signs in with the new token', async () => {
    const expiringTokens: TokenSet = {
      accessToken: 'old-access',
      idToken: 'old-id',
      refreshToken: 'stored-refresh',
      expiresAt: Date.now() - 1_000,
    };
    const refresh = jest.fn().mockResolvedValue({ accessToken: 'new-access', idToken: 'new-id', expiresInSeconds: 3600 });
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(expiringTokens), refreshClient: { refresh } });

    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('token').props.children).toBe('new-access'));
    expect(screen.getByTestId('idToken').props.children).toBe('new-id');
    expect(refresh).toHaveBeenCalledWith('stored-refresh');
    expect(deps.saveTokens).toHaveBeenCalled();
  });

  const expiredStored: TokenSet = {
    accessToken: 'old-access',
    idToken: 'old-id',
    refreshToken: 'stored-refresh',
    expiresAt: Date.now() - 1_000,
  };

  it('signs out and clears storage when cognito rejects the refresh token', async () => {
    const refresh = jest.fn().mockRejectedValue(new RefreshRejectedError('revoked'));
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(expiredStored), refreshClient: { refresh } });

    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedOut'));
    expect(deps.clearTokens).toHaveBeenCalled();
  });

  it('keeps the session when the refresh cannot reach cognito', async () => {
    // The silent-logout bug: a cold start with no network yet threw here,
    // and the session was cleared even though the refresh token had weeks
    // of life left. Offline must never cost the user their login.
    const refresh = jest.fn().mockRejectedValue(new RefreshUnavailableError('offline'));
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(expiredStored), refreshClient: { refresh } });

    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedIn'));
    expect(deps.clearTokens).not.toHaveBeenCalled();
  });

  it('keeps the session when refresh fails with an unexpected error', async () => {
    // Anything not explicitly a rejection is treated as transient: losing a
    // valid session is worse than briefly holding a stale token.
    const refresh = jest.fn().mockRejectedValue(new Error('boom'));
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(expiredStored), refreshClient: { refresh } });

    await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedIn'));
    expect(deps.clearTokens).not.toHaveBeenCalled();
  });

  it('completeSignIn saves the new tokens and moves to signedIn', async () => {
    const deps = makeDeps();
    const user = await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedOut'));

    await act(async () => {
      fireEvent.press(user.getByText('sign in'));
    });

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedIn'));
    expect(screen.getByTestId('token').props.children).toBe('fresh-access');
    expect(screen.getByTestId('idToken').props.children).toBe('fresh-id');
    expect(deps.saveTokens).toHaveBeenCalled();
  });

  it('signOut clears tokens and moves to signedOut', async () => {
    const validTokens: TokenSet = {
      accessToken: 'stored-access',
      idToken: 'stored-id',
      refreshToken: 'stored-refresh',
      expiresAt: Date.now() + 3_600_000,
    };
    const deps = makeDeps({ loadTokens: jest.fn().mockResolvedValue(validTokens) });
    const user = await render(
      <AuthProvider deps={deps}>
        <TestHarness />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedIn'));

    await act(async () => {
      fireEvent.press(user.getByText('sign out'));
    });

    await waitFor(() => expect(screen.getByTestId('status').props.children).toBe('signedOut'));
    expect(deps.clearTokens).toHaveBeenCalled();
  });
});
