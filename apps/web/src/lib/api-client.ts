import type { ApiError } from "./api-types";

// In dev, use empty string so requests go through Vite proxy (/api -> backend)
// In production, set VITE_API_URL to the real backend URL
export const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

const ACCESS_KEY = "auth.accessToken";
const REFRESH_KEY = "auth.refreshToken";

export const tokenStore = {
  getAccess: () => (typeof window !== "undefined" ? localStorage.getItem(ACCESS_KEY) : null),
  getRefresh: () => (typeof window !== "undefined" ? localStorage.getItem(REFRESH_KEY) : null),
  set: (access: string, refresh?: string) => {
    localStorage.setItem(ACCESS_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear: () => {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export class ApiException extends Error {
  status: number;
  data: ApiError | null;
  constructor(status: number, data: ApiError | null, message: string) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

function formatMessage(data: ApiError | null, fallback: string): string {
  if (!data) return fallback;
  if (Array.isArray(data.message)) return data.message.join(", ");
  return data.message || data.error || fallback;
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefresh(): Promise<string | null> {
  const refreshToken = tokenStore.getRefresh();
  if (!refreshToken) return null;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const base = API_BASE_URL || window.location.origin;
        const res = await fetch(`${base}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        // Backend rotates refresh tokens: the old one is revoked after this call, so we
        // MUST persist the new refreshToken or the next refresh would be reuse-detected.
        const json = (await res.json()) as { accessToken: string; refreshToken?: string };
        tokenStore.set(json.accessToken, json.refreshToken);
        return json.accessToken;
      } catch {
        return null;
      } finally {
        // reset after microtask so concurrent callers share
        setTimeout(() => (refreshPromise = null), 0);
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  auth?: boolean;
  signal?: AbortSignal;
}

async function doFetch(
  path: string,
  opts: RequestOptions,
  token: string | null,
): Promise<Response> {
  const base = API_BASE_URL || window.location.origin;
  const url = new URL(`${base}${path}`);
  if (opts.query) {
    Object.entries(opts.query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    });
  }
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.auth !== false && token) headers["Authorization"] = `Bearer ${token}`;
  return fetch(url.toString(), {
    method: opts.method ?? "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  let token = tokenStore.getAccess();
  let res = await doFetch(path, opts, token);

  if (res.status === 401 && opts.auth !== false) {
    const newToken = await tryRefresh();
    if (newToken) {
      res = await doFetch(path, opts, newToken);
    } else {
      tokenStore.clear();
    }
  }

  if (res.status === 204) return undefined as T;

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const errData = data && typeof data === "object" ? (data as ApiError) : null;
    throw new ApiException(
      res.status,
      errData,
      formatMessage(errData, res.statusText || "Request failed"),
    );
  }

  return data as T;
}
