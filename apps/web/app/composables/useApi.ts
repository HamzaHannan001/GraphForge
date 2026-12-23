import type { ApiResponse } from '@graphforge/shared';

/** An error returned by the API, or a failure to reach it. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly details: unknown;

  constructor(code: string, message: string, status: number | null, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Turns anything thrown by a request into a message that can be shown to the user. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

/**
 * Typed client for the GraphForge API. Unwraps the `{ success, data }`
 * envelope and converts every failure into an `ApiError`, so pages only deal
 * with data or one kind of error.
 */
export function useApi() {
  const configured = useRuntimeConfig().public.apiBase;
  // An empty base means the API shares this app's origin (the Vercel
  // deployment). Server-side rendering has no "current page" to resolve a
  // relative URL against, so it uses the incoming request's origin.
  const baseURL = configured || (import.meta.server ? useRequestURL().origin : '');

  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

  async function request<T>(path: string, method: Method, body?: unknown): Promise<T> {
    let response: ApiResponse<T> | undefined;
    try {
      response = await $fetch<ApiResponse<T>>(path, {
        baseURL,
        method,
        // Always send a JSON body with POST/PATCH so the content type is set.
        body:
          method === 'POST' || method === 'PATCH'
            ? ((body ?? {}) as Record<string, unknown>)
            : undefined,
      });
    } catch (cause) {
      const failure = cause as { data?: unknown; status?: number };
      const payload = failure.data as ApiResponse<never> | undefined;
      if (payload !== undefined && payload !== null && payload.success === false) {
        throw new ApiError(
          payload.error.code,
          payload.error.message,
          failure.status ?? null,
          payload.error.details,
        );
      }
      throw new ApiError(
        'NETWORK_ERROR',
        `Cannot reach the GraphForge API at ${baseURL}. Is it running?`,
        null,
      );
    }
    // 204 No Content (DELETE) has no envelope.
    if (response === undefined || response === null || (response as unknown) === '') {
      return undefined as T;
    }
    if (!response.success) {
      throw new ApiError(response.error.code, response.error.message, null, response.error.details);
    }
    return response.data;
  }

  return {
    get: <T>(path: string) => request<T>(path, 'GET'),
    post: <T>(path: string, body?: unknown) => request<T>(path, 'POST', body),
    patch: <T>(path: string, body: unknown) => request<T>(path, 'PATCH', body),
    delete: (path: string) => request<void>(path, 'DELETE'),
  };
}
