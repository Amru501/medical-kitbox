import { expect, test, vi } from "vitest";

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));

vi.mock("../api/client", async () => {
  const { default: createClient } = await import("openapi-fetch");
  return { api: createClient({ baseUrl: "http://example.test", fetch: fetchMock }) };
});

import { createHousehold } from "./householdApi";

test("sends household fields as a JSON object", async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: "synthetic-id" }), {
    status: 201,
    headers: { "Content-Type": "application/json" },
  }));

  const household = { house_name: "Synthetic House", building_number: "S-101", village_or_ward: "Test Ward" };
  await createHousehold(household);

  const request = fetchMock.mock.calls[0][0] as Request;
  expect(request.method).toBe("POST");
  expect(request.headers.get("Content-Type")).toBe("application/json");
  expect(await request.json()).toEqual(household);
});
