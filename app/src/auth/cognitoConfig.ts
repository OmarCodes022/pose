import Constants from 'expo-constants';

// Real values come from the SAM stack Outputs (UserPoolHostedUiDomain,
// UserPoolClientId - infra/sam/template.yaml) once deployed; app.json's
// "extra" block carries them as build-time config, not hardcoded here.

interface CognitoConfig {
  domain: string;
  clientId: string;
  region: string;
}

function stripProtocol(value: string): string {
  return value.replace(/^https?:\/\//, '');
}

function readConfig(): CognitoConfig {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  return {
    domain: stripProtocol(String(extra.cognitoDomain ?? '')),
    clientId: String(extra.cognitoClientId ?? ''),
    region: String(extra.cognitoRegion ?? 'eu-west-1'),
  };
}

export const cognitoConfig = readConfig();

export const discovery = {
  authorizationEndpoint: `https://${cognitoConfig.domain}/oauth2/authorize`,
  tokenEndpoint: `https://${cognitoConfig.domain}/oauth2/token`,
  revocationEndpoint: `https://${cognitoConfig.domain}/oauth2/revoke`,
};
