import type { ZodType } from 'zod';

/** Prefix of every backend route (docs/api). */
export const API_PREFIX = '/api/v1';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

/** Error returned by {@link apiRequest}; read `code`, never `message`. */
export class ApiError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;
  /** Stable error code from the API contract, e.g. `CSRF_REJECTED`. */
  readonly code: string;
  /** Extra data sent by the API, or `null`. */
  readonly details: unknown;
  /** Seconds to wait before retrying, from `Retry-After` on a 429. */
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    details: unknown = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Options of {@link apiRequest}. */
export interface ApiRequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** JSON-serialisable value, or `FormData` for a file upload. */
  body?: unknown;
  /** Shared Zod schema used to check the success payload. */
  schema?: ZodType<T>;
  /** Extra headers, such as `If-Match` or `Idempotency-Key`. */
  headers?: Record<string, string>;
  /**
   * Calls the unauthorised handler on a 401. Disable it for routes where a
   * 401 is an expected answer, such as `GET /auth/me` or the login itself.
   */
  redirectOnUnauthorized?: boolean;
}

let unauthorizedHandler: (() => void) | undefined;

/**
 * Registers what happens when the session has expired (a 401 answer).
 * @param handler Usually a redirect to the login page; `undefined` clears it.
 */
export function setUnauthorizedHandler(handler: (() => void) | undefined) {
  unauthorizedHandler = handler;
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

async function toApiError(response: Response): Promise<ApiError> {
  const retryAfter = parseRetryAfter(response.headers.get('Retry-After'));
  try {
    const body = (await response.json()) as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
    };
    if (typeof body.code === 'string') {
      return new ApiError(
        response.status,
        body.code,
        typeof body.message === 'string' ? body.message : body.code,
        body.details ?? null,
        retryAfter,
      );
    }
  } catch {
    // Not JSON (proxy page, empty body): fall through to a generic error.
  }
  return new ApiError(
    response.status,
    'INTERNAL_ERROR',
    'Réponse inattendue du serveur.',
    null,
    retryAfter,
  );
}

/**
 * Single entry point to the backend: adds the prefix, sends the session
 * cookie, sets `X-CSRF-Protection: 1` on mutations and turns every failure
 * into an {@link ApiError} carrying the contract `code`.
 * @param path Route after the prefix, e.g. `/auth/me`.
 * @param options Method, body, response schema and headers.
 * @returns The parsed payload, or `undefined` for a 204.
 * @throws ApiError on an HTTP error, a network failure or an invalid payload.
 */
export async function apiRequest<T = void>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    schema,
    headers = {},
    redirectOnUnauthorized = true,
  } = options;
  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };
  if (!SAFE_METHODS.has(method)) finalHeaders['X-CSRF-Protection'] = '1';
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers: finalHeaders,
      body: payload,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Connexion au serveur impossible. Vérifiez votre réseau.',
    );
  }

  if (!response.ok) {
    const error = await toApiError(response);
    if (response.status === 401 && redirectOnUnauthorized) {
      unauthorizedHandler?.();
    }
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json();
  if (!schema) return data as T;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'Réponse du serveur invalide.',
    );
  }
  return parsed.data;
}
