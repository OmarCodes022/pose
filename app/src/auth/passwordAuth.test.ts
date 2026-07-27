import { createPasswordAuthClient, PasswordAuthError } from './passwordAuth';

function fakeFetch(response: { ok: boolean; status?: number; json: () => Promise<unknown> }) {
  return jest.fn().mockResolvedValue(response) as unknown as typeof fetch;
}

describe('createPasswordAuthClient', () => {
  it('posts a USER_PASSWORD_AUTH InitiateAuth and returns the tokens', async () => {
    const fetchFn = fakeFetch({
      ok: true,
      json: async () => ({
        AuthenticationResult: { AccessToken: 'acc', IdToken: 'id', RefreshToken: 'ref', ExpiresIn: 3600 },
      }),
    });
    const client = createPasswordAuthClient('eu-west-1', 'client-1', fetchFn);

    const result = await client.signIn('lea@studiolea.fr', 'hunter2');

    expect(result).toEqual({ accessToken: 'acc', idToken: 'id', refreshToken: 'ref', expiresInSeconds: 3600 });
    expect(fetchFn).toHaveBeenCalledWith(
      'https://cognito-idp.eu-west-1.amazonaws.com/',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth' }),
      }),
    );
    const [, init] = (fetchFn as jest.Mock).mock.calls[0];
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      AuthFlow: 'USER_PASSWORD_AUTH',
      ClientId: 'client-1',
      AuthParameters: { USERNAME: 'lea@studiolea.fr', PASSWORD: 'hunter2' },
    });
  });

  it('maps NotAuthorizedException to the bad-credentials message', async () => {
    const fetchFn = fakeFetch({
      ok: false,
      status: 400,
      json: async () => ({ __type: 'NotAuthorizedException', message: 'Incorrect username or password.' }),
    });
    const client = createPasswordAuthClient('eu-west-1', 'client-1', fetchFn);

    await expect(client.signIn('a@b.c', 'x')).rejects.toMatchObject({
      name: 'PasswordAuthError',
      userMessage: 'Incorrect email or password.',
    });
  });

  it('maps a disabled USER_PASSWORD_AUTH flow to the gap message, whatever the error type', async () => {
    const fetchFn = fakeFetch({
      ok: false,
      status: 400,
      json: async () => ({
        __type: 'com.amazonaws.cognito#InvalidParameterException',
        message: 'USER_PASSWORD_AUTH flow not enabled for this client',
      }),
    });
    const client = createPasswordAuthClient('eu-west-1', 'client-1', fetchFn);

    await expect(client.signIn('a@b.c', 'x')).rejects.toMatchObject({
      userMessage: 'Password sign-in is not enabled for this account yet. Use Continue with Google.',
    });
  });

  it('rejects a challenge response instead of half-signing-in', async () => {
    const fetchFn = fakeFetch({
      ok: true,
      json: async () => ({ ChallengeName: 'NEW_PASSWORD_REQUIRED', ChallengeParameters: {} }),
    });
    const client = createPasswordAuthClient('eu-west-1', 'client-1', fetchFn);

    const promise = client.signIn('a@b.c', 'x');
    await expect(promise).rejects.toBeInstanceOf(PasswordAuthError);
    await expect(promise).rejects.toMatchObject({ code: 'ChallengeRequired' });
  });

  it('falls back to a generic message for unknown errors', async () => {
    const fetchFn = fakeFetch({ ok: false, status: 500, json: async () => ({ __type: 'InternalErrorException' }) });
    const client = createPasswordAuthClient('eu-west-1', 'client-1', fetchFn);

    await expect(client.signIn('a@b.c', 'x')).rejects.toMatchObject({ userMessage: 'Could not sign in. Try again.' });
  });
});
