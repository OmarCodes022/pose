import Constants from 'expo-constants';

// Real value is the SAM stack WebSocketUrl Output (infra/sam/template.yaml)
// once deployed; app.json's "extra" block carries it as build-time
// config, same pattern as apiConfig.ts/cognitoConfig.ts.
function readWsApiUrl(): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  return String(extra.wsApiUrl ?? '').replace(/\/$/, '');
}

export const wsApiUrl = readWsApiUrl();
