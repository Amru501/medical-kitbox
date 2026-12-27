import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authedFetch, clearSession, login, logout } from "./session";

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const doctorMe = {
  id: "00000000-0000-4000-8000-000000000001",
  full_name: "Dr. Synthetic Example",
  email: "doctor@example.test",
  role: "doctor",
  facility_id: "00000000-0000-4000-8000-000000000002",
  is_active: true,
};

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", "http://api.example.test");
  clearSession();
});

afterEach(() => {
  clearSession();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("hospital-web auth session", () => {
  it("supports two-step TOTP login and keeps tokens out of localStorage", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(), setItem, removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: "http_401", message: "MFA code required" }, detail: "MFA code required" }))
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "acc-1", token_type: "bearer", expires_in: 900, refresh_token: "ref-1" }))
      .mockResolvedValueOnce(jsonResponse(200, doctorMe));
    vi.stubGlobal("fetch", fetchMock);

    await expect(login("doctor@example.test", "secret")).rejects.toMatchObject({ code: "mfa_required" });

    const me = await login("doctor@example.test", "secret", "123456");
    expect(me.role).toBe("doctor");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toEqual({
      email: "doctor@example.test",
      password: "secret",
      totp_code: "123456",
    });
    expect(setItem).not.toHaveBeenCalled();
  });

  it("maps invalid MFA, enrollment required, locked, and rate limited errors", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { detail: "Invalid MFA code" }))
      .mockResolvedValueOnce(jsonResponse(403, { detail: "MFA enrollment required" }))
      .mockResolvedValueOnce(jsonResponse(423, { detail: "Account temporarily locked" }))
      .mockResolvedValueOnce(jsonResponse(429, { detail: "Too many login attempts" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(login("doctor@example.test", "pw", "000000")).rejects.toMatchObject({ code: "mfa_invalid" });
    await expect(login("doctor@example.test", "pw")).rejects.toMatchObject({ code: "mfa_enrollment_required" });
    await expect(login("doctor@example.test", "pw")).rejects.toMatchObject({ code: "locked" });
    await expect(login("doctor@example.test", "pw")).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("rejects non-hospital roles and logs them out immediately", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "acc-w", token_type: "bearer", expires_in: 900, refresh_token: "ref-w" }))
      .mockResolvedValueOnce(jsonResponse(200, { ...doctorMe, role: "worker" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(login("worker@example.test", "pw")).rejects.toMatchObject({ code: "not_hospital_staff" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe("http://api.example.test/api/v1/auth/logout");
  });

  it("refreshes an expired access token once on 401 and clears session on logout", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "acc-1", token_type: "bearer", expires_in: 900, refresh_token: "ref-1" }))
      .mockResolvedValueOnce(jsonResponse(200, doctorMe))
      .mockResolvedValueOnce(jsonResponse(401, { detail: "expired" }))
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "acc-2", token_type: "bearer", expires_in: 900, refresh_token: "ref-2" }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await login("doctor@example.test", "pw", "123456");
    const response = await authedFetch("http://api.example.test/api/v1/hospital/dashboard");
    expect(response.status).toBe(200);
    const retryHeaders = fetchMock.mock.calls[4][1].headers as Headers;
    expect(retryHeaders.get("Authorization")).toBe("Bearer acc-2");

    await logout();
    expect(fetchMock.mock.calls[5][0]).toBe("http://api.example.test/api/v1/auth/logout");
  });
});
