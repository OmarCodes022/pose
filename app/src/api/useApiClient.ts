import { useMemo } from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiBaseUrl } from './apiConfig';
import { createApiClient, type ApiClient } from './client';

export function useApiClient(): ApiClient {
  const { accessToken } = useAuth();
  return useMemo(() => createApiClient(apiBaseUrl, () => accessToken), [accessToken]);
}
