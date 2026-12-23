import { apiErrorBodySchema, type ApiErrorInfo } from '@/lib/validation';

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: ApiErrorInfo };

/**
 * JSON fetch wrapper for client components. It never throws: network errors
 * and non-2xx responses both come back as { ok: false, error }.
 */
export async function apiFetch<T>(
  url: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal } = {},
): Promise<ApiResult<T>> {
  const { method = 'GET', body, signal } = options;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return {
        ok: false,
        status: 0,
        error: { code: 'network_error', message: 'The request timed out. Please try again.' },
      };
    }
    return {
      ok: false,
      status: 0,
      error: {
        code: 'network_error',
        message: 'Network error. Check your connection and try again.',
      },
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const parsed = apiErrorBodySchema.safeParse(payload);
    if (parsed.success) {
      return { ok: false, status: response.status, error: parsed.data.error };
    }
    return {
      ok: false,
      status: response.status,
      error: {
        code: 'server_error',
        message: `Request failed (${response.status}). Please try again.`,
      },
    };
  }

  return { ok: true, status: response.status, data: payload as T };
}
