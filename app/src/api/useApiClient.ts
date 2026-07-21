import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiBaseUrl } from './apiConfig';
import { createApiClient, type ApiClient } from './client';

// idToken, not accessToken - see AuthContext.tsx for why.
export function useApiClient(): ApiClient {
  const { idToken } = useAuth();
  return useMemo(() => createApiClient(apiBaseUrl, () => idToken), [idToken]);
}
