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
  it('not blocked with an active service and a street + city', async () => {
    mockGet({ addr_street: '12 rue des Lilas', addr_city: 'Paris' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.blocked).toBe(false);
    expect(result.current.reason).toBeNull();
  });

  it('blocked with reason services when the active-services list is empty', async () => {
    mockGet({ addr_street: '12 rue des Lilas', addr_city: 'Paris' }, []);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('services');
  });

  it('blocked with reason address when both street and city are whitespace-only', async () => {
    mockGet({ addr_street: '   ', addr_city: '   ' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('address');
  });

  it('blocked with reason address when the street is set but the city is blank', async () => {
    mockGet({ addr_street: '12 rue des Lilas', addr_city: '' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('address');
  });

  it('blocked with reason address when the city is set but the street is blank', async () => {
    mockGet({ addr_street: '', addr_city: 'Paris' }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.blocked).toBe(true));
    expect(result.current.reason).toBe('address');
  });

  it('not blocked when postcode and access notes are both absent - they are optional', async () => {
    mockGet({ addr_street: '12 rue des Lilas', addr_city: 'Paris', addr_zip: null, addr_access_txt: null }, [service]);
    const { result } = await renderHook(() => useAiBlocked(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.blocked).toBe(false);
  });

  it('services wins as the routing reason when both gaps exist', async () => {
    mockGet({ addr_street: null, addr_city: null }, []);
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
