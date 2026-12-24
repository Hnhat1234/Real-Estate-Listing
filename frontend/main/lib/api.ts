import { tokenStore } from "./token-store";
import type { AuthResponse, ErrorEnvelope } from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/v1"
).replace(/\/+$/, "");

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(
    code: string,
    status: number,
    message: string,
    details: unknown = null,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  retryOnExpired?: boolean;
}

let refreshPromise: Promise<AuthResponse | null> | null = null;

async function doRefresh(): Promise<AuthResponse | null> {
  const refreshToken = tokenStore.getRefreshToken();
  if (!refreshToken) return null;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    tokenStore.clear();
    return null;
  }

  const data = (await response.json()) as AuthResponse;
  tokenStore.setSession(data);
  return data;
}

export function refreshSession(): Promise<AuthResponse | null> {
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  const data = text ? parseJson(text) : null;

  if (!response.ok) {
    const envelope = data as ErrorEnvelope | null;
    const error = envelope && typeof envelope === "object" ? envelope.error : undefined;
    throw new ApiError(
      error?.code ?? "UNKNOWN_ERROR",
      response.status,
      error?.message ?? "Request failed.",
      error?.details ?? null,
      error?.requestId ?? null,
    );
  }

  return data as T;
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = "GET", body, auth = true } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = tokenStore.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", 0, "Unable to reach the server.");
  }

  return readResponse<T>(response);
}

async function rawRequest<T>(path: string, body: Blob, contentType: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": contentType };
  const token = tokenStore.getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers,
      body,
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", 0, "Unable to reach the server.");
  }

  return readResponse<T>(response);
}

async function executeWithRefresh<T>(send: () => Promise<T>, retryOnExpired: boolean): Promise<T> {
  try {
    return await send();
  } catch (err) {
    if (err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED") {
      tokenStore.clear();
    } else if (err instanceof ApiError && err.status === 401) {
      if (retryOnExpired && err.code === "TOKEN_EXPIRED") {
        const refreshed = await refreshSession();
        if (refreshed) {
          return send();
        }
        tokenStore.clear();
      } else if (err.code === "TOKEN_REVOKED" || err.code === "TOKEN_INVALID") {
        tokenStore.clear();
      }
    }
    throw err;
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { retryOnExpired = true } = options;
  return executeWithRefresh(() => request<T>(path, options), retryOnExpired);
}

export async function apiUpload<T>(path: string, body: Blob, contentType?: string): Promise<T> {
  return executeWithRefresh(
    () => rawRequest<T>(path, body, contentType || body.type),
    true,
  );
}
