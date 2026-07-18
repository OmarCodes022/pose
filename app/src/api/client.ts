// Thin typed fetch client against services/api. fetchFn is injected
// so this is testable with a fake - no real network in tests.

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  delete(path: string): Promise<void>;
}

type FetchFn = typeof fetch;

export function createApiClient(
  baseUrl: string,
  getAccessToken: () => string | null,
  fetchFn: FetchFn = fetch,
): ApiClient {
  function authHeaders(): Record<string, string> {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async function parse<T>(response: Response, method: string, path: string): Promise<T> {
    if (!response.ok) {
      throw new ApiError(response.status, `${method} ${path} failed with status ${response.status}`);
    }
    return (await response.json()) as T;
  }

  return {
    async get<T>(path: string): Promise<T> {
      const response = await fetchFn(`${baseUrl}${path}`, { headers: authHeaders() });
      return parse<T>(response, 'GET', path);
    },

    async post<T>(path: string, body: unknown): Promise<T> {
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parse<T>(response, 'POST', path);
    },

    async patch<T>(path: string, body: unknown): Promise<T> {
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parse<T>(response, 'PATCH', path);
    },

    async delete(path: string): Promise<void> {
      const response = await fetchFn(`${baseUrl}${path}`, { method: 'DELETE', headers: authHeaders() });
      if (!response.ok) {
        throw new ApiError(response.status, `DELETE ${path} failed with status ${response.status}`);
      }
    },
  };
}
