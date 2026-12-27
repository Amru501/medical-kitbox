// In-memory patient session only — never store tokens in localStorage or sessionStorage.
let accessToken: string | null = null;
let expiresAtMs: number | null = null;

export const IDLE_TIMEOUT_MS = 10 * 60 * 1000;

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

export function clearPatientSession(): void {
  accessToken = null;
  expiresAtMs = null;
}

export function isPatientSessionActive(now: number = Date.now()): boolean {
  if (!accessToken) return false;
  if (expiresAtMs !== null && now >= expiresAtMs) {
    clearPatientSession();
    return false;
  }
  return true;
}

function saveToken(token: string, expiresInSeconds: number): void {
  accessToken = token;
  expiresAtMs = Date.now() + expiresInSeconds * 1000;
}

export async function patientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (accessToken && isPatientSessionActive() && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  return fetch(input, { ...init, headers });
}

export async function signInWithGoogle(idToken: string): Promise<void> {
  const response = await fetch(apiUrl("/api/v1/patient/auth/google"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: idToken }),
  });
  if (!response.ok) {
    throw new Error("Could not sign in with Google. Make sure your household email is verified.");
  }
  const data = (await response.json()) as { access_token: string; expires_in: number };
  saveToken(data.access_token, data.expires_in);
}

export async function requestEmailLink(email: string): Promise<void> {
  const response = await fetch(apiUrl("/api/v1/patient/auth/email-link"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!response.ok) {
    throw new Error("Could not send the sign-in link right now. Please try again.");
  }
}

export async function verifyEmailLink(token: string): Promise<void> {
  const response = await fetch(apiUrl("/api/v1/patient/auth/email-link/verify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) {
    throw new Error("This sign-in link did not work or has expired. Please ask for a new one.");
  }
  const data = (await response.json()) as { access_token: string; expires_in: number };
  saveToken(data.access_token, data.expires_in);
}
