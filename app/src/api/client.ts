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
  // No "Bearer " prefix - AWS API Gateway's native COGNITO_USER_POOLS
  // authorizer expects the raw token in Authorization, not the usual
  // OAuth Bearer convention. Confirmed by hand: the real backend
  // rejects "Bearer <token>" outright with a 401 before the request
  // ever reaches Lambda, since it tries to parse the whole string
  // (prefix included) as a JWT.
  function authHeaders(): Record<string, string> {
    const token = getAccessToken();
    return token ? { Authorization: token } : {};
  }

  // Surfaces the server's own {"error": "..."} message when present, so
  // the UI can show what actually went wrong (e.g. "A link attempt is
  // already in progress") instead of a generic status code. Falls back
  // to a method/path/status string when the body is empty or unparseable.
  async function readErrorMessage(response: Response, method: string, path: string): Promise<string> {
    try {
      const body = (await response.json()) as { error?: unknown };
      if (body && typeof body.error === 'string' && body.error.trim()) return body.error;
    } catch {
      // non-JSON or empty body: fall through to the generic message
    }
    return `${method} ${path} failed with status ${response.status}`;
  }

  async function parse<T>(response: Response, method: string, path: string): Promise<T> {
    if (!response.ok) {
      throw new ApiError(response.status, await readErrorMessage(response, method, path));
    }
    return (await response.json()) as T;
  }

  // Every request funnels through here so a network-LEVEL failure - fetch
  // itself REJECTS (RN's "TypeError: Network request failed", an AbortError,
  // a DNS/connection failure), as opposed to resolving with a not-ok
  // Response - is normalised to ApiError status 0, the offline sentinel the
  // UI keys its "No connection" state on. A resolved-but-not-ok Response is
  // untouched here: parse() still throws ApiError(response.status) for it.
  async function doFetch(url: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, init);
    } catch {
      throw new ApiError(0, 'network');
    }
  }

  return {
    async get<T>(path: string): Promise<T> {
      const response = await doFetch(`${baseUrl}${path}`, { headers: authHeaders() });
      return parse<T>(response, 'GET', path);
    },

    async post<T>(path: string, body: unknown): Promise<T> {
      const response = await doFetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parse<T>(response, 'POST', path);
    },

    async patch<T>(path: string, body: unknown): Promise<T> {
      const response = await doFetch(`${baseUrl}${path}`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parse<T>(response, 'PATCH', path);
    },

    async delete(path: string): Promise<void> {
      const response = await doFetch(`${baseUrl}${path}`, { method: 'DELETE', headers: authHeaders() });
      if (!response.ok) {
        throw new ApiError(response.status, await readErrorMessage(response, 'DELETE', path));
      }
    },
  };
}
