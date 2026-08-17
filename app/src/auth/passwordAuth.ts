// Email + password sign-in via Cognito's InitiateAuth USER_PASSWORD_AUTH
// flow, called directly against the regional cognito-idp endpoint (plain
// JSON POST - no SDK needed). fetchFn is injected so tests use a fake.
//
// STATUS: ALLOW_USER_PASSWORD_AUTH is enabled on the app client, both in
// infra/sam/template.yaml (ProviderUserPoolClient.ExplicitAuthFlows) and on
// the live dev client (verified against Cognito), so this flow works at
// runtime. If a real password sign-in still fails it is not this code:
//   - the user-pool has no UsernameConfiguration, so usernames are CASE
//     SENSITIVE; two accounts differing only in email case can coexist and
//     a case mismatch reads back as "Incorrect email or password". We do
//     NOT auto-lowercase here, since that could target the wrong account.
//   - a NEW_PASSWORD_REQUIRED / MFA challenge returns no tokens; the app has
//     no challenge UI, so we surface it rather than faking a half sign-in.
// The screen shows the real Cognito error in every case; success is never
// faked.

export interface PasswordSignInResult {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

// Carries a user-facing message so the screen can show the real reason.
export class PasswordAuthError extends Error {
  constructor(
    readonly code: string,
    readonly userMessage: string,
  ) {
    super(`${code}: ${userMessage}`);
    this.name = 'PasswordAuthError';
  }
}

export interface PasswordAuthClient {
  signIn(email: string, password: string): Promise<PasswordSignInResult>;
}

type FetchFn = typeof fetch;

const MSG_BAD_CREDENTIALS = 'Incorrect email or password.';
const MSG_FLOW_DISABLED = 'Password sign-in is not enabled for this account yet. Use Continue with Google.';
const MSG_NOT_CONFIRMED = 'Confirm your email first, then sign in again.';
const MSG_RESET_REQUIRED = 'Your password must be reset before you can sign in.';
const MSG_CHALLENGE = 'This account needs an extra sign-in step the app does not support yet. Use Continue with Google.';
const MSG_GENERIC = 'Could not sign in. Try again.';

interface CognitoErrorBody {
  __type?: string;
  message?: string;
}

// Cognito writes the type as "com.amazonaws...#NotAuthorizedException" in
// some responses and bare in others - keep only the final segment.
function errorType(body: CognitoErrorBody): string {
  const raw = body.__type ?? '';
  const hash = raw.lastIndexOf('#');
  return hash >= 0 ? raw.slice(hash + 1) : raw;
}

function mapError(body: CognitoErrorBody): PasswordAuthError {
  const type = errorType(body);
  const message = body.message ?? '';
  // Defensive only: the flow is enabled now, but if it were ever disabled
  // again Cognito signals it in the message (under more than one type), so
  // match on the message rather than a single type.
  if (/flow not enabled/i.test(message)) return new PasswordAuthError(type || 'FlowNotEnabled', MSG_FLOW_DISABLED);
  switch (type) {
    case 'NotAuthorizedException':
    case 'UserNotFoundException':
      return new PasswordAuthError(type, MSG_BAD_CREDENTIALS);
    case 'UserNotConfirmedException':
      return new PasswordAuthError(type, MSG_NOT_CONFIRMED);
    case 'PasswordResetRequiredException':
      return new PasswordAuthError(type, MSG_RESET_REQUIRED);
    // InvalidParameterException used to mean "flow not enabled"; now that the
    // flow is on it means a malformed request, so fall through to generic.
    default:
      return new PasswordAuthError(type || 'Unknown', MSG_GENERIC);
  }
}

export function createPasswordAuthClient(region: string, clientId: string, fetchFn: FetchFn = fetch): PasswordAuthClient {
  return {
    async signIn(email: string, password: string): Promise<PasswordSignInResult> {
      const response = await fetchFn(`https://cognito-idp.${region}.amazonaws.com/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-amz-json-1.1',
          'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
        },
        body: JSON.stringify({
          AuthFlow: 'USER_PASSWORD_AUTH',
          ClientId: clientId,
          AuthParameters: { USERNAME: email, PASSWORD: password },
        }),
      });

      const body = (await response.json().catch(() => ({}))) as CognitoErrorBody & {
        AuthenticationResult?: {
          AccessToken?: string;
          IdToken?: string;
          RefreshToken?: string;
          ExpiresIn?: number;
        };
      };

      if (!response.ok) throw mapError(body);

      const auth = body.AuthenticationResult;
      // A challenge response (MFA, forced new password) has no tokens; the
      // app has no challenge UI, so surface it rather than half-signing-in.
      if (!auth?.AccessToken || !auth.IdToken || !auth.RefreshToken) {
        throw new PasswordAuthError('ChallengeRequired', MSG_CHALLENGE);
      }

      return {
        accessToken: auth.AccessToken,
        idToken: auth.IdToken,
        refreshToken: auth.RefreshToken,
        expiresInSeconds: auth.ExpiresIn ?? 3600,
      };
    },
  };
}
