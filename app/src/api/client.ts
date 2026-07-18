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
}

type FetchFn = typeof fetch;

export function createApiClient(
  baseUrl: string,
  getAccessToken: () => string | null,
  fetchFn: FetchFn = fetch,
): ApiClient {
  return {
    async get<T>(path: string): Promise<T> {
      const token = getAccessToken();
      const response = await fetchFn(`${baseUrl}${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!response.ok) {
        throw new ApiError(response.status, `GET ${path} failed with status ${response.status}`);
      }

      return (await response.json()) as T;
    },
  };
}
