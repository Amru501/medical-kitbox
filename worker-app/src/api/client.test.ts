import { expect, test, vi } from "vitest";

const { forward } = vi.hoisted(() => ({ forward: vi.fn() }));
vi.mock("../auth/session", () => ({ authedFetch: forward }));

test("forwards JSON as a text body for the Android HTTP bridge", async () => {
  vi.stubEnv("VITE_API_URL", "http://example.test");
  forward.mockResolvedValue(new Response(JSON.stringify({ id: "synthetic-id" }), {
    status: 201,
    headers: { "Content-Type": "application/json" },
  }));
  const { api } = await import("./client");
  const body = { house_name: "Synthetic House", building_number: "S-101", village_or_ward: "Test Ward" };
  await api.POST("/api/v1/households", { body });
  const [url, init] = forward.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("http://example.test/api/v1/households");
  expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  expect(typeof init.body).toBe("string");
  expect(JSON.parse(init.body as string)).toEqual(body);
  vi.unstubAllEnvs();
});
