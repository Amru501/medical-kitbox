import type { components } from "../api/schema";
import { LoginError } from "./LoginError";

export type CurrentUser = components["schemas"]["CurrentUserResponse"];
export type HospitalRole = "doctor" | "hospital_admin";

const ALLOWED_ROLES = new Set<string>(["doctor", "hospital_admin"]);

// Keep tokens in memory only; never write tokens or credentials to localStorage.
let accessToken: string | null = null;
let refreshToken: string | null = null;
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

function extractMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  if ("error" in payload && payload.error && typeof payload.error === "object" && "message" in payload.error) {
    return String(payload.error.message ?? "");
  }
  if ("detail" in payload && typeof payload.detail === "string") {
    return payload.detail;
  }
  return "";
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function clearSession(): void {
  accessToken = null;
  refreshToken = null;
}

function setTokens(nextAccess: string, nextRefresh: string): void {
  accessToken = nextAccess;
  refreshToken = nextRefresh;
}

async function refreshTokens(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    if (!refreshToken) {
      clearSession();
      return false;
    }
    try {
      const response = await fetch(apiUrl("/api/v1/auth/refresh"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!response.ok) {
        clearSession();
        return false;
      }
      const data = (await parseJson(response)) as { access_token?: unknown; refresh_token?: unknown } | null;
      if (typeof data?.access_token !== "string" || typeof data?.refresh_token !== "string") {
        clearSession();
        return false;
      }
      setTokens(data.access_token, data.refresh_token);
      return true;
    } catch {
      clearSession();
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
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const isAuthCall = url.includes("/api/v1/auth/login") || url.includes("/api/v1/auth/refresh");
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  let response = await fetch(input, { ...init, headers });
  if (response.status === 401 && !isAuthCall) {
    const refreshed = await refreshTokens();
    if (refreshed && accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
      response = await fetch(input, { ...init, headers });
    }
  }
  return response;
}

export async function login(email: string, password: string, totpCode?: string): Promise<CurrentUser> {
  const body: { email: string; password: string; totp_code?: string } = { email, password };
  if (totpCode) body.totp_code = totpCode;

  let response: Response;
  try {
    response = await fetch(apiUrl("/api/v1/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new LoginError("network");
  }

  const payload = await parseJson(response);
  if (response.status === 423) throw new LoginError("locked");
  if (response.status === 429) throw new LoginError("rate_limited");
  if (response.status === 403) {
    const message = extractMessage(payload).toLowerCase();
    if (message.includes("mfa enrollment")) throw new LoginError("mfa_enrollment_required");
    throw new LoginError("unknown");
  }
  if (response.status === 401) {
    const message = extractMessage(payload).toLowerCase();
    if (message.includes("mfa code required")) throw new LoginError("mfa_required");
    if (message.includes("invalid mfa")) throw new LoginError("mfa_invalid");
    throw new LoginError("invalid");
  }
  if (!response.ok) throw new LoginError("unknown");

  const tokens = payload as { access_token?: unknown; refresh_token?: unknown } | null;
  if (typeof tokens?.access_token !== "string" || typeof tokens?.refresh_token !== "string") {
    throw new LoginError("unknown");
  }
  setTokens(tokens.access_token, tokens.refresh_token);

  let meResponse: Response;
  try {
    meResponse = await fetch(apiUrl("/api/v1/me"), {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
  } catch {
    clearSession();
    throw new LoginError("network");
  }

  if (!meResponse.ok) {
    clearSession();
    throw new LoginError("unknown");
  }
  const me = (await parseJson(meResponse)) as CurrentUser | null;
  if (!me || typeof me.role !== "string") {
    clearSession();
    throw new LoginError("unknown");
  }
  if (!ALLOWED_ROLES.has(me.role)) {
    await logout();
    throw new LoginError("not_hospital_staff");
  }
  return me;
}

export async function logout(): Promise<void> {
  const currentAccess = accessToken;
  const currentRefresh = refreshToken;
  try {
    if (currentAccess && currentRefresh) {
      await fetch(apiUrl("/api/v1/auth/logout"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${currentAccess}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: currentRefresh }),
      }).catch(() => undefined);
    }
  } finally {
    clearSession();
  }
}
