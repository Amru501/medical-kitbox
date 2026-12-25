/**
 * Backend auth contract (checked against backend/app/auth and GET /api/v1/me):
 *
 * POST /api/v1/auth/login
 *   body: { email, password }  — not username
 *   200: { access_token, token_type, expires_in, refresh_token }
 *   401: invalid credentials (also used for inactive accounts)
 *   423: account locked (HTTP 423 Locked, not 403)
 *   429: too many login attempts
 *
 * POST /api/v1/auth/refresh
 *   body: { refresh_token }  — JSON body, not a cookie or query param
 *   200: same TokenResponse shape; refresh tokens rotate
 *
 * POST /api/v1/auth/logout
 *   body: { refresh_token }
 *   header: Authorization: Bearer <access_token>
 *   204: empty body
 *
 * GET /api/v1/me
 *   header: Authorization: Bearer <access_token>
 *   200: { id, full_name, email, role, facility_id, is_active }
 *   role is on this payload (worker | doctor | hospital_admin | system_operator)
 */
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import type { components } from "../api/schema";
import { LoginError } from "./LoginError";

export type CurrentUser = components["schemas"]["CurrentUserResponse"];

const ACCESS_KEY = "access_token";
const REFRESH_KEY = "refresh_token";
const PREFIX = "kitbox-worker_";

let accessToken: string | null = null;
let refreshToken: string | null = null;
let storageReady = false;
let refreshInFlight: Promise<boolean> | null = null;

function apiBaseUrl(): string {
  const baseUrl = import.meta.env.VITE_API_URL;
  if (!baseUrl) {
    throw new Error("VITE_API_URL must be configured.");
  }
  return baseUrl.replace(/\/$/, "");
}

function apiUrl(path: string): string {
  return `${apiBaseUrl()}${path}`;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

function isLoginOrRefresh(url: string): boolean {
  return url.includes("/api/v1/auth/login") || url.includes("/api/v1/auth/refresh");
}

function asLoginError(error: unknown): LoginError {
  if (error instanceof LoginError) {
    return error;
  }
  if (error instanceof TypeError) {
    return new LoginError("network");
  }
  return new LoginError("unknown");
}

async function ensureStorage(): Promise<void> {
  if (storageReady) {
    return;
  }
  await SecureStorage.setKeyPrefix(PREFIX);
  storageReady = true;
}

async function persistTokens(nextAccess: string, nextRefresh: string): Promise<void> {
  await ensureStorage();
  accessToken = nextAccess;
  refreshToken = nextRefresh;
  await SecureStorage.set(ACCESS_KEY, nextAccess);
  await SecureStorage.set(REFRESH_KEY, nextRefresh);
}

export async function clearTokens(): Promise<void> {
  await ensureStorage();
  accessToken = null;
  refreshToken = null;
  await SecureStorage.remove(ACCESS_KEY);
  await SecureStorage.remove(REFRESH_KEY);
}

async function loadTokens(): Promise<void> {
  await ensureStorage();
  const storedAccess = await SecureStorage.get(ACCESS_KEY);
  const storedRefresh = await SecureStorage.get(REFRESH_KEY);
  accessToken = typeof storedAccess === "string" ? storedAccess : null;
  refreshToken = typeof storedRefresh === "string" ? storedRefresh : null;
}

async function parseJson<T>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  return JSON.parse(text) as T;
}

type TokenPayload = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
};

function readTokens(payload: TokenPayload | null): TokenPayload {
  if (
    payload === null ||
    typeof payload.access_token !== "string" ||
    typeof payload.refresh_token !== "string"
  ) {
    throw new LoginError("unknown");
  }
  return payload;
}

async function fetchMe(token: string): Promise<CurrentUser> {
  const response = await fetch(apiUrl("/api/v1/me"), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new LoginError("unknown");
  }
  const me = await parseJson<CurrentUser>(response);
  if (me === null || typeof me.role !== "string") {
    throw new LoginError("unknown");
  }
  return me;
}

async function requireWorker(me: CurrentUser, tokens: TokenPayload): Promise<CurrentUser> {
  if (me.role === "worker") {
    return me;
  }
  try {
    await fetch(apiUrl("/api/v1/auth/logout"), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: tokens.refresh_token }),
    });
  } finally {
    await clearTokens();
  }
  throw new LoginError("not_worker");
}

async function refreshTokens(): Promise<boolean> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  refreshInFlight = (async () => {
    if (!refreshToken) {
      await clearTokens();
      return false;
    }
    try {
      const response = await fetch(apiUrl("/api/v1/auth/refresh"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!response.ok) {
        await clearTokens();
        return false;
      }
      const tokens = readTokens(await parseJson<TokenPayload>(response));
      await persistTokens(tokens.access_token, tokens.refresh_token);
      return true;
    } catch {
      await clearTokens();
      return false;
    }
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

export async function authedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const url = requestUrl(input);
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  let response = await fetch(input, { ...init, headers });
  if (response.status === 401 && !isLoginOrRefresh(url)) {
    const refreshed = await refreshTokens();
    if (refreshed && accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
      response = await fetch(input, { ...init, headers });
    }
  }
  return response;
}

export async function login(email: string, password: string): Promise<CurrentUser> {
  let response: Response;
  try {
    response = await fetch(apiUrl("/api/v1/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
  } catch (error) {
    throw asLoginError(error);
  }

  if (response.status === 401) {
    throw new LoginError("invalid");
  }
  if (response.status === 423) {
    throw new LoginError("locked");
  }
  if (!response.ok) {
    throw new LoginError("unknown");
  }

  let tokens: TokenPayload;
  try {
    tokens = readTokens(await parseJson<TokenPayload>(response));
  } catch (error) {
    throw asLoginError(error);
  }
  await persistTokens(tokens.access_token, tokens.refresh_token);

  try {
    const me = await fetchMe(tokens.access_token);
    return await requireWorker(me, tokens);
  } catch (error) {
    if (error instanceof LoginError && error.code === "not_worker") {
      throw error;
    }
    await clearTokens();
    throw asLoginError(error);
  }
}

export async function restoreSession(): Promise<CurrentUser | null> {
  await loadTokens();
  if (!refreshToken && !accessToken) {
    return null;
  }
  if (!accessToken && refreshToken) {
    const refreshed = await refreshTokens();
    if (!refreshed || !accessToken) {
      return null;
    }
  }
  try {
    const me = await fetchMe(accessToken as string);
    const tokens: TokenPayload = {
      access_token: accessToken as string,
      refresh_token: refreshToken as string,
      expires_in: 0,
      token_type: "bearer",
    };
    return await requireWorker(me, tokens);
  } catch (error) {
    if (error instanceof LoginError && error.code === "not_worker") {
      throw error;
    }
    const refreshed = await refreshTokens();
    if (!refreshed || !accessToken || !refreshToken) {
      return null;
    }
    try {
      const me = await fetchMe(accessToken);
      return await requireWorker(me, {
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 0,
        token_type: "bearer",
      });
    } catch (retryError) {
      if (retryError instanceof LoginError && retryError.code === "not_worker") {
        throw retryError;
      }
      await clearTokens();
      return null;
    }
  }
}

export async function logout(): Promise<void> {
  const currentAccess = accessToken;
  const currentRefresh = refreshToken;
  try {
    if (currentAccess && currentRefresh) {
      let response = await fetch(apiUrl("/api/v1/auth/logout"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${currentAccess}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: currentRefresh }),
      });
      if (response.status === 401) {
        const refreshed = await refreshTokens();
        if (refreshed && accessToken && refreshToken) {
          await fetch(apiUrl("/api/v1/auth/logout"), {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ refresh_token: refreshToken }),
          });
        }
      }
    }
  } finally {
    await clearTokens();
  }
}
