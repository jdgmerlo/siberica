export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requiredPermission?: string;

  constructor(
    message: string,
    status: number,
    options?: { code?: string; requiredPermission?: string },
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = options?.code;
    this.requiredPermission = options?.requiredPermission;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  tenantId?: number | null;
  headers?: Record<string, string>;
  credentials?: RequestCredentials;
  signal?: AbortSignal;
  fallbackError?: string;
}

export type ApiRequester = <T>(path: string, options?: ApiRequestOptions) => Promise<T>;

export function buildApiHeaders(options?: ApiRequestOptions): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SIBERICA',
    ...(options?.headers || {}),
  };

  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (typeof options?.tenantId === 'number' && options.tenantId > 0) {
    headers['X-Tenant-Id'] = String(options.tenantId);
  }
  if (options?.body !== undefined && !(options.body instanceof FormData)) {
    if (!headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
  }
  return headers;
}

export async function apiRequest<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  const method = options?.method || 'GET';
  const headers = buildApiHeaders(options);
  const body =
    options?.body === undefined
      ? undefined
      : options.body instanceof FormData || typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body);

  const res = await fetch(path, {
    method,
    headers,
    body,
    credentials: options?.credentials ?? 'same-origin',
    signal: options?.signal,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const message =
      (obj && typeof obj.error === 'string' && obj.error) ||
      options?.fallbackError ||
      `Error HTTP ${res.status}`;
    throw new ApiClientError(message, res.status, {
      code: obj && typeof obj.code === 'string' ? obj.code : undefined,
      requiredPermission:
        obj && typeof obj.requiredPermission === 'string' ? obj.requiredPermission : undefined,
    });
  }

  return parsed as T;
}
