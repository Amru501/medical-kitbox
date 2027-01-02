import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import type { HouseholdRecord, LocalRepository } from "../db/repository";
import { AppLockContext } from "../lock/AppLockContext";
import CreateHouseholdPage from "./CreateHouseholdPage";
import HouseholdPage from "./HouseholdPage";
import HouseholdsPage from "./HouseholdsPage";

vi.mock("./householdApi", () => ({
  fetchAllHouseholds: vi.fn(async () => {
    throw new Error("offline");
  }),
  getHousehold: vi.fn(async () => {
    throw new Error("offline");
  }),
  createHousehold: vi.fn(async () => {
    throw new Error("should_not_call_online_api");
  }),
}));

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.clearAllMocks();
});

const makeHousehold = (n: number, name: string, sync_state: HouseholdRecord["sync_state"]): HouseholdRecord => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  server_id: sync_state === "Synced" ? `00000000-0000-4000-9000-${String(n).padStart(12, "0")}` : null,
  house_name: name,
  building_number: String(n),
  village_or_ward: "Ward 1",
  primary_facility_id: null,
  consent_recorded_at: null,
  head_person_id: null,
  sync_state,
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
});

test("HouseholdsPage reads from local DB and shows every sync state badge", async () => {
  const rows: HouseholdRecord[] = [
    makeHousehold(1, "House Queued", "Queued"),
    makeHousehold(2, "House Syncing", "Syncing"),
    makeHousehold(3, "House Synced", "Synced"),
    makeHousehold(4, "House Failed", "Failed"),
    makeHousehold(5, "House Review", "Needs review"),
  ];
  const repo = {
    listHouseholds: vi.fn(async () => rows),
  } as unknown as LocalRepository;

  render(
    <AppLockContext.Provider value={{ repository: repo, syncNow: vi.fn(async () => {}), requestLogout: vi.fn(async () => {}) }}>
      <HouseholdsPage />
    </AppLockContext.Provider>,
  );

  expect(await screen.findByText("House Queued")).toBeTruthy();
  expect(screen.getByText("Queued")).toBeTruthy();
  expect(screen.getByText("Syncing")).toBeTruthy();
  expect(screen.getByText("Synced")).toBeTruthy();
  expect(screen.getByText("Failed")).toBeTruthy();
  expect(screen.getByText("Needs review")).toBeTruthy();
});

test("CreateHouseholdPage saves locally with state Queued and triggers sync queue", async () => {
  const upsertHousehold = vi.fn(async () => {});
  const put = vi.fn(async () => {});
  const syncNow = vi.fn(async () => {});
  const repo = { upsertHousehold, put } as unknown as LocalRepository;

  render(
    <AppLockContext.Provider value={{ repository: repo, syncNow, requestLogout: vi.fn(async () => {}) }}>
      <CreateHouseholdPage />
    </AppLockContext.Provider>,
  );

  fireEvent.change(screen.getByLabelText("House name"), { target: { value: "Offline House" } });
  fireEvent.change(screen.getByLabelText("Building number"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Village or ward"), { target: { value: "East Ward" } });
  fireEvent.click(screen.getByRole("button", { name: "Save household" }));

  await waitFor(() => {
    expect(upsertHousehold).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
    expect(syncNow).toHaveBeenCalled();
  });
  expect(upsertHousehold).toHaveBeenCalledWith(
    expect.objectContaining({
      house_name: "Offline House",
      sync_state: "Queued",
      server_id: null,
    }),
  );
  expect(window.location.hash).toMatch(/^#\/households\/[0-9a-f-]{36}$/);
});

test("HouseholdPage edits a household locally with state Queued and triggers sync queue", async () => {
  const household = makeHousehold(1, "Old House", "Synced");
  let current = household;
  const upsertHousehold = vi.fn(async (next: HouseholdRecord) => {
    current = next;
  });
  const put = vi.fn(async () => {});
  const syncNow = vi.fn(async () => {});
  const repo = {
    getHousehold: vi.fn(async () => current),
    listPeopleByHousehold: vi.fn(async () => []),
    listVisitsByHousehold: vi.fn(async () => []),
    upsertHousehold,
    put,
  } as unknown as LocalRepository;

  render(
    <AppLockContext.Provider value={{ repository: repo, syncNow, requestLogout: vi.fn(async () => {}) }}>
      <HouseholdPage householdId={household.id} />
    </AppLockContext.Provider>,
  );

  expect(await screen.findByText("Old House")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Edit household" }));
  fireEvent.change(screen.getByLabelText("House name"), { target: { value: "Updated House" } });
  fireEvent.click(screen.getByRole("button", { name: "Save household" }));

  await waitFor(() => {
    expect(upsertHousehold).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledTimes(1);
    expect(syncNow).toHaveBeenCalled();
  });
  expect(upsertHousehold).toHaveBeenCalledWith(
    expect.objectContaining({
      id: household.id,
      server_id: household.server_id,
      house_name: "Updated House",
      sync_state: "Queued",
    }),
  );
  expect(await screen.findByText("Updated House")).toBeTruthy();
});
