import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPatientSession,
  isPatientSessionActive,
  requestEmailLink,
  signInWithGoogle,
  verifyEmailLink,
} from "./session";

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  vi.stubEnv("VITE_API_URL", "http://api.example.test");
  clearPatientSession();
});

afterEach(() => {
  clearPatientSession();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("patient-web session", () => {
  it("supports Google sign-in and email-link sign-in without touching localStorage", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(), setItem, removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "g-tok", expires_in: 60 }))
      .mockResolvedValueOnce(jsonResponse(200, { status: "if_eligible_link_sent" }))
      .mockResolvedValueOnce(jsonResponse(200, { access_token: "e-tok", expires_in: 60 }));
    vi.stubGlobal("fetch", fetchMock);

    await signInWithGoogle("id-token-placeholder");
    expect(isPatientSessionActive()).toBe(true);
    clearPatientSession();
    expect(isPatientSessionActive()).toBe(false);

    await requestEmailLink("head@example.test");
    await verifyEmailLink("magic-token");
    expect(isPatientSessionActive()).toBe(true);
    expect(isPatientSessionActive(Date.now() + 61_000)).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });
});
