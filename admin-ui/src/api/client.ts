/**
 * Talks to /api/v1. The access token lives in memory only; the refresh token is an
 * HttpOnly cookie the page cannot read (X-Session-Mode: cookie). On 401 TOKEN_EXPIRED
 * the client refreshes once — all requests waiting at that moment share the same
 * refresh, because a refresh token can be used only once — and repeats the request.
 */

export const API_BASE = '/api/v1';

export interface ValidationDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field errors of a 422 VALIDATION_FAILED response. */
  get fieldErrors(): ValidationDetail[] {
    return Array.isArray(this.details)
      ? (this.details as unknown[]).filter(
          (d): d is ValidationDetail =>
            typeof d === 'object' && d !== null && typeof (d as ValidationDetail).path === 'string',
        )
      : [];
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: { page: number; limit: number; total: number; totalPages: number } & Record<string, unknown>;
  status: number;
}

interface TokenResponse {
  accessToken: string;
  expiresIn: number;
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let sessionEndedHandler: (() => void) | null = null;

export const session = {
  setToken(token: string | null) {
    accessToken = token;
  },
  hasToken: () => accessToken !== null,
  /** Called when the session cannot be renewed (logged out elsewhere, disabled, expired). */
  onEnded(handler: (() => void) | null) {
    sessionEndedHandler = handler;
  },
};

const baseHeaders = (): Record<string, string> => ({
  'X-Session-Mode': 'cookie',
  ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
});

async function readBody(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type') ?? '';
  if (response.status === 204) return null;
  return type.includes('application/json') ? response.json() : response.text();
}

function toError(response: Response, body: unknown): ApiError {
  const error = (body as { error?: { code?: string; message?: string; details?: unknown; requestId?: string } })?.error;
  return new ApiError(
    response.status,
    error?.code ?? `HTTP_${response.status}`,
    error?.message ?? (response.status >= 500 ? 'The server had a problem. Please try again.' : 'Request failed'),
    error?.details,
    error?.requestId ?? response.headers.get('x-request-id') ?? undefined,
  );
}

/** Renews the access token with the refresh cookie; one refresh at a time. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'X-Session-Mode': 'cookie' },
        credentials: 'same-origin',
      });
      if (!response.ok) {
        accessToken = null;
        return false;
      }
      const body = (await response.json()) as { data: TokenResponse };
      accessToken = body.data.accessToken;
      return true;
    } catch {
      return false;
    } finally {
      // let the next expiry start a new refresh
      setTimeout(() => {
        refreshing = null;
      }, 0);
    }
  })();
  return refreshing;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  /** multipart upload (banners, QR codes); sent as-is */
  form?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export function buildUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return `${API_BASE}${path}${text ? `?${text}` : ''}`;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { ...baseHeaders(), ...options.headers };
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  return fetch(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers,
    body,
    credentials: 'same-origin',
    signal: options.signal,
  });
}

async function sendWithRefresh(path: string, options: RequestOptions): Promise<Response> {
  let response = await send(path, options);
  if (response.status === 401) {
    const body = (await response
      .clone()
      .json()
      .catch(() => null)) as { error?: { code?: string } } | null;
    if (body?.error?.code === 'TOKEN_EXPIRED') {
      if (await refreshSession()) response = await send(path, options);
      else sessionEndedHandler?.();
    } else if (accessToken) {
      // token refused for another reason (disabled account, reused token): the session is over
      sessionEndedHandler?.();
    }
  }
  return response;
}

/** JSON request to /api/v1; resolves with { data, meta } or throws ApiError. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const response = await sendWithRefresh(path, options);
  const body = await readBody(response);
  if (!response.ok) throw toError(response, body);
  const envelope = body as { data?: T; meta?: ApiResult<T>['meta'] } | null;
  return { data: envelope?.data as T, meta: envelope?.meta, status: response.status };
}

/** Downloads a file response (CSV export, payment proof) and saves it in the browser. */
export async function download(path: string, query: RequestOptions['query'], fallbackName: string): Promise<void> {
  const response = await sendWithRefresh(path, { query });
  if (!response.ok) throw toError(response, await readBody(response));
  const disposition = response.headers.get('content-disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A protected file (payment proof) as a Blob, fetched with the sign-in token. */
export async function fetchFile(path: string): Promise<Blob> {
  const response = await sendWithRefresh(path, {});
  if (!response.ok) throw toError(response, await readBody(response));
  return response.blob();
}

/** A fresh Idempotency-Key for one money action (a retry of the same action reuses it). */
export const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
