import Constants from 'expo-constants';

// Real value is the SAM stack RestApiUrl Output (infra/sam/template.yaml)
// once deployed; app.json's "extra" block carries it as build-time
// config, same pattern as cognitoConfig.ts.
function readApiBaseUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  return String(extra.apiBaseUrl ?? '').replace(/\/$/, '');
}

export const apiBaseUrl = readApiBaseUrl();
