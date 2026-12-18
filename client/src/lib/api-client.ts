import {
  API_ERROR_CODES,
  type ApiErrorCode,
  type LoginResponseDto,
} from '@qms/shared';

export interface ApiPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: ApiPaginationMeta;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: ApiErrorCode;
    messageAr: string;
    fieldErrors?: Record<string, string[]>;
  };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: ApiErrorCode;
  public readonly messageAr: string;
  public readonly fieldErrors?: Record<string, string[]>;

  constructor(params: {
    status: number;
    code: ApiErrorCode;
    messageAr: string;
    fieldErrors?: Record<string, string[]>;
  }) {
    super(params.messageAr);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.messageAr = params.messageAr;
    this.fieldErrors = params.fieldErrors;
  }
}

const API_BASE_URL =
  import.meta.env.VITE_API_URL?.replace(/\/+$/, '') || '/api';

let inMemoryAccessToken: string | null = null;

export type RefreshOutcome =
  | { status: 'ok'; accessToken: string; session: LoginResponseDto }
  // Server definitively rejected the refresh cookie (401/403): session gone.
  | { status: 'rejected' }
  // Network error / 5xx: session may still be valid; never treat as logout.
  | { status: 'transient' };

let refreshPromise: Promise<RefreshOutcome> | null = null;
let sessionExpiredHandler: (() => void) | null = null;
const accessTokenListeners = new Set<(token: string | null) => void>();

function notifyAccessTokenListeners(token: string | null): void {
  for (const listener of accessTokenListeners) {
    listener(token);
  }
}

export function subscribeAccessTokenChange(
  listener: (token: string | null) => void,
): () => void {
  accessTokenListeners.add(listener);
  return () => {
    accessTokenListeners.delete(listener);
  };
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
  notifyAccessTokenListeners(token);
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function registerSessionExpiredHandler(handler: () => void): void {
  sessionExpiredHandler = handler;
}

async function requestSessionRefresh(): Promise<RefreshOutcome> {
  try {
    const response = await fetchWithTimeout(
      `${API_BASE_URL}/auth/refresh`,
      { method: 'POST', credentials: 'include' },
      15_000,
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        setAccessToken(null);
        return { status: 'rejected' };
      }
      return { status: 'transient' };
    }
    const json = (await response.json()) as ApiSuccessResponse<LoginResponseDto>;
    setAccessToken(json.data.accessToken);
    return {
      status: 'ok',
      accessToken: json.data.accessToken,
      session: json.data,
    };
  } catch {
    // Network failure: keep whatever session state we had. Clearing the
    // session marker here would kick a still-signed-in user to login
    // after a single dropped connection.
    return { status: 'transient' };
  }
}

async function requestSessionRefreshWithTabLock(): Promise<RefreshOutcome> {
  const lockManager =
    typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (lockManager) {
    try {
      const lockedResult = lockManager.request('qms-auth-refresh', () =>
        requestSessionRefresh(),
      );
      return await lockedResult;
    } catch {
      // Web Locks may be unavailable on restricted origins; refresh still
      // works in-tab without cross-tab serialization.
      return requestSessionRefresh();
    }
  }
  return requestSessionRefresh();
}

/**
 * Single-flight refresh shared by bootstrap and 401 retries. Distinguishes
 * definitive auth rejection (401/403) from transient network/server errors so
 * temporary hiccups never clear the session. The in-tab promise deduplicates
 * concurrent callers, and the Web Locks API serializes refreshes across tabs
 * so cookie rotation avoids racing across windows.
 */
export async function refreshAccessToken(): Promise<RefreshOutcome> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = requestSessionRefreshWithTabLock().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

/**
 * Retry policy for React Query: one retry for transient failures, never for
 * 4xx responses (the request needs a different input, session, or permission).
 */
export function shouldRetryApiRequest(
  failureCount: number,
  error: unknown,
): boolean {
  const isNonRetryableClientError =
    error instanceof ApiClientError &&
    error.status >= 400 &&
    error.status < 500;
  return failureCount < 1 && !isNonRetryableClientError;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRefresh?: boolean;
  /** Abort after this long (default 30s; uploads get longer). */
  timeoutMs?: number;
}

export const API_TIMEOUT_MESSAGE_AR =
  'الطلب أخد وقت طويل والسيرفر ما ردش؛ تأكد من الإنترنت وحاول مرة أخرى.';

/**
 * fetch with a hard timeout so a slow/hung server never leaves the UI
 * loading forever. Caller cancellation stays distinguishable.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const callerSignal = init.signal;
  let timedOut = false;
  const onCallerAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason);
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new ApiClientError({
        status: 0,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: API_TIMEOUT_MESSAGE_AR,
      });
    }
    if (callerSignal?.aborted) {
      throw new ApiClientError({
        status: 0,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: 'تم إلغاء الطلب.',
      });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const json = (await response.json()) as Partial<ApiErrorResponse>;
    if (json.error) {
      return new ApiClientError({
        status: response.status,
        code: json.error.code,
        messageAr: json.error.messageAr,
        fieldErrors: json.error.fieldErrors,
      });
    }
  } catch {
    // Non-JSON response fallback handled below
  }

  return new ApiClientError({
    status: response.status,
    code: API_ERROR_CODES.INTERNAL_ERROR,
    messageAr: 'تعذر إتمام الطلب، يرجى المحاولة مرة أخرى.',
  });
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessResponse<T>> {
  const {
    body,
    headers: customHeaders,
    skipAuthRefresh = false,
    timeoutMs,
    ...rest
  } = options;

  const headers = new Headers(customHeaders);
  const isFormData = body instanceof FormData;
  if (!isFormData && body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const requestInit: RequestInit = {
    ...rest,
    headers,
    credentials: 'include',
    body: isFormData
      ? (body as FormData)
      : body !== undefined
        ? JSON.stringify(body)
        : undefined,
  };

  const effectiveTimeoutMs = timeoutMs ?? (isFormData ? 180_000 : 30_000);
  let response = await fetchWithTimeout(
    `${API_BASE_URL}${normalizedPath}`,
    requestInit,
    effectiveTimeoutMs,
  );

  if (
    response.status === 401 &&
    !skipAuthRefresh &&
    !normalizedPath.startsWith('/auth/login') &&
    !normalizedPath.startsWith('/auth/refresh')
  ) {
    const refresh = await refreshAccessToken();
    if (refresh.status === 'ok') {
      headers.set('Authorization', `Bearer ${refresh.accessToken}`);
      response = await fetchWithTimeout(
        `${API_BASE_URL}${normalizedPath}`,
        { ...requestInit, headers },
        effectiveTimeoutMs,
      );
    } else if (refresh.status === 'rejected') {
      sessionExpiredHandler?.();
    }
    // Transient refresh failure: surface the original error, keep session.
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ApiSuccessResponse<T>;
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const headers = new Headers();
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  let response = await fetchWithTimeout(
    `${API_BASE_URL}${normalizedPath}`,
    { method: 'GET', headers, credentials: 'include' },
    120_000,
  );

  if (response.status === 401) {
    const refresh = await refreshAccessToken();
    if (refresh.status === 'ok') {
      headers.set('Authorization', `Bearer ${refresh.accessToken}`);
      response = await fetchWithTimeout(
        `${API_BASE_URL}${normalizedPath}`,
        { method: 'GET', headers, credentials: 'include' },
        120_000,
      );
    } else if (refresh.status === 'rejected') {
      sessionExpiredHandler?.();
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.blob();
}

/**
 * Fetch every page of a paginated list (100/page) so counts and dropdowns
 * never silently drop rows past the first 100.
 */
export async function fetchAllPages<T>(
  path: string,
): Promise<{ items: T[]; total: number }> {
  const separator = path.includes('?') ? '&' : '?';
  const first = await apiRequest<T[]>(
    `${path}${separator}page=1&limit=100`,
  );
  const items = [...first.data];
  const totalPages = first.meta?.totalPages ?? 1;
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await apiRequest<T[]>(
      `${path}${separator}page=${page}&limit=100`,
    );
    items.push(...next.data);
  }
  return { items, total: first.meta?.total ?? items.length };
}
