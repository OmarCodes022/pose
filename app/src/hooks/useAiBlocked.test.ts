import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import { createElement, type ReactNode } from 'react';
import { useApiClient } from '../api/useApiClient';
import { useAiBlocked } from './useAiBlocked';

jest.mock('../api/useApiClient');

function mockGet(tenant: object, services: object[]) {
  (useApiClient as jest.Mock).mockReturnValue({
    get: jest.fn((path: string) => {
      if (path === '/tenant') return Promise.resolve(tenant);
      if (path.startsWith('/services')) return Promise.resolve({ services });
      return Promise.resolve({});
    }),
  });
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return createElement(QueryClientProvider, { client: queryClient }, children);
}

const service = { service_id: 's1', active: true };

describe('useAiBlocked', () => {
  it('not blocked with an active service and an address', async () => {
    mockGet({ business_address: '12 rue des Lilas' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.blocked).toBe(false);
    expect(result.current.reason).toBeNull();
  });

  it('blocked with reason services when the active-services list is empty', async () => {
    mockGet({ business_address: '12 rue des Lilas' }, []);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('services');
  });

  it('blocked with reason address when the address is whitespace-only', async () => {
    mockGet({ business_address: '   ' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('address');
  });

  it('services wins as the routing reason when both gaps exist', async () => {
    mockGet({ business_address: null }, []);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('services');
    expect(result.current.noAddress).toBe(true);
  });

  it('loading data never blocks', async () => {
    (useApiClient as jest.Mock).mockReturnValue({ get: jest.fn(() => new Promise(() => {})) });
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    expect(result.current.blocked).toBe(false);
    expect(result.current.loading).toBe(true);
  });
});
