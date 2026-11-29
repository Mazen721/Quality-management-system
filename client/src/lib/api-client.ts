import { API_ERROR_CODES, type ApiErrorCode } from '@qms/shared';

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
let refreshPromise: Promise<string | null> | null = null;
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

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        setAccessToken(null);
        return null;
      }
      const json = (await response.json()) as ApiSuccessResponse<{
        accessToken: string;
      }>;
      setAccessToken(json.data.accessToken);
      return inMemoryAccessToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRefresh?: boolean;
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
  const { body, headers: customHeaders, skipAuthRefresh = false, ...rest } =
    options;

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

  let response = await fetch(`${API_BASE_URL}${normalizedPath}`, requestInit);

  if (
    response.status === 401 &&
    !skipAuthRefresh &&
    !normalizedPath.startsWith('/auth/login') &&
    !normalizedPath.startsWith('/auth/refresh')
  ) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      headers.set('Authorization', `Bearer ${refreshedToken}`);
      response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
        ...requestInit,
        headers,
      });
    } else {
      sessionExpiredHandler?.();
    }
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

  let response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (response.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      response = await fetch(`${API_BASE_URL}${normalizedPath}`, {
        method: 'GET',
        headers,
        credentials: 'include',
      });
    } else {
      sessionExpiredHandler?.();
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.blob();
}
