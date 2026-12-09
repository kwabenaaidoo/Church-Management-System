import type { User } from '../types';

export const API_BASE = `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}/api`;

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public data?: unknown,
    public errors?: { field: string; message: string }[],
  ) {
    super(message);
  }
}

// The access token lives in memory only; the refresh token is an httpOnly cookie.
let accessToken: string | null = null;
let onSessionExpired: () => void = () => {};
export const setSessionExpiredHandler = (fn: () => void) => (onSessionExpired = fn);
export const setToken = (token: string | null) => (accessToken = token);

async function send(path: string, init: RequestInit & { timeout?: number } = {}) {
  const headers = new Headers(init.headers);
  headers.set('x-requested-with', 'church-app');
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    return await fetch(API_BASE + path, {
      ...init,
      headers,
      credentials: 'include',
      signal: init.timeout ? AbortSignal.timeout(init.timeout) : init.signal,
    });
  } catch {
    throw new ApiError('Network error. Check your connection.', 0, 'NETWORK');
  }
}

async function toError(res: Response) {
  const body = await res.json().catch(() => null);
  // A gateway error without our JSON shape means the API itself was unreachable.
  if (!body && res.status >= 500) return new ApiError('Network error. The server is unreachable.', 0, 'NETWORK');
  return new ApiError(body?.message ?? 'Request failed.', res.status, body?.code ?? 'ERROR', body?.data, body?.errors);
}

let refreshing: Promise<User> | null = null;

/** Single-flight, and serialised across tabs so rotation doesn't race. */
export function refreshSession(): Promise<User> {
  refreshing ??= (async () => {
    const run = async () => {
      const res = await send('/auth/refresh', { method: 'POST', timeout: 10_000 });
      if (!res.ok) throw await toError(res);
      const { data } = await res.json();
      accessToken = data.accessToken;
      return data.user as User;
    };
    return navigator.locks ? navigator.locks.request('cms-refresh', run) : run();
  })().finally(() => (refreshing = null));
  return refreshing;
}

async function authed(path: string, init: RequestInit & { timeout?: number }) {
  let res = await send(path, init);
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    try {
      await refreshSession();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onSessionExpired();
      throw e;
    }
    res = await send(path, init);
  }
  if (!res.ok) throw await toError(res);
  return res;
}

async function request<T>(method: string, path: string, body?: unknown, timeout?: number): Promise<T> {
  const res = await authed(path, { method, body: body === undefined ? undefined : JSON.stringify(body), timeout });
  const json = await res.json();
  return json.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, timeout?: number) => request<T>('POST', path, body, timeout),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
  blob: async (path: string) => (await authed(path, { method: 'GET' })).blob(),
  download: async (path: string) => {
    const res = await authed(path, { method: 'GET' });
    const name = /filename="?([^"]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download';
    saveBlob(await res.blob(), name);
  },
};

export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  const s = search.toString();
  return s ? `?${s}` : '';
};
