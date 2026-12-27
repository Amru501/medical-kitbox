import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import type { HouseholdRecord, LocalRepository, PersonRecord, VisitRecord } from "../db/repository";
import HouseholdPage from "../households/HouseholdPage";
import { AppLockContext } from "../lock/AppLockContext";
import { clinicalPolicy } from "./clinicalPolicy";
import VisitWizard from "./VisitWizard";

const { onlinePost, onlineGetHousehold } = vi.hoisted(() => ({
  onlinePost: vi.fn(),
  onlineGetHousehold: vi.fn(),
}));

vi.mock("../api/client", () => ({ api: { POST: onlinePost } }));
vi.mock("../households/householdApi", () => ({
  getHousehold: onlineGetHousehold,
  createPerson: vi.fn(),
  requestEmailVerification: vi.fn(),
  setHouseholdHead: vi.fn(),
  updatePerson: vi.fn(),
  verifyPersonEmail: vi.fn(),
}));

const originalPolicy = structuredClone(clinicalPolicy);

afterEach(() => {
  cleanup();
  Object.assign(clinicalPolicy, structuredClone(originalPolicy));
  vi.clearAllMocks();
});

const queuedHousehold: HouseholdRecord = {
  id: "00000000-0000-4000-8000-000000000001",
  server_id: null,
  house_name: "Queued House",
  building_number: "9",
  village_or_ward: "West Ward",
  primary_facility_id: null,
  consent_recorded_at: null,
  head_person_id: null,
  sync_state: "Queued",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
};

const queuedPerson: PersonRecord = {
  id: "00000000-0000-4000-8000-000000000002",
  server_id: null,
  household_id: queuedHousehold.id,
  full_name: "Queued Member",
  date_of_birth: "1990-01-01",
  sex: "female",
  relationship_to_head: "self",
  blood_group: "unknown",
  phone: null,
  email: null,
  email_verified_at: null,
  is_pregnant: null,
  status: "active",
  status_date: null,
  visible_to_head: true,
  notes_for_doctor: null,
  sync_state: "Queued",
  created_at: "2026-05-01T00:00:00Z",
  updated_at: "2026-05-01T00:00:00Z",
};

test("VisitWizard keeps review screen and saves locally for a still-queued household", async () => {
  clinicalPolicy.readings.pulse = { unit: "test-unit", minimum: 1, maximum: 200 };
  const saveVisitBundle = vi.fn(async () => {});
  const syncNow = vi.fn(async () => {});
  const repo = {
    getHousehold: vi.fn(async () => queuedHousehold),
    listPeopleByHousehold: vi.fn(async () => [queuedPerson]),
    saveVisitBundle,
  } as unknown as LocalRepository;

  render(
    <AppLockContext.Provider value={{ repository: repo, syncNow, requestLogout: vi.fn(async () => {}) }}>
      <VisitWizard householdId={queuedHousehold.id} />
    </AppLockContext.Provider>,
  );

  fireEvent.click(await screen.findByRole("checkbox", { name: "Queued Member" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.change(screen.getByLabelText("Pulse · test-unit"), { target: { value: "72" } });
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  expect(screen.getByText(/Pulse · 72 test-unit/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Save visit" }));
  expect(await screen.findByRole("heading", { name: "Visit saved" })).toBeTruthy();

  await waitFor(() => {
    expect(saveVisitBundle).toHaveBeenCalledTimes(1);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });
  expect(onlinePost).not.toHaveBeenCalled();
});

test("HouseholdPage shows queued visits with Queued badge", async () => {
  const queuedVisit: VisitRecord = {
    id: "00000000-0000-4000-8000-000000000020",
    server_id: null,
    household_id: queuedHousehold.id,
    worker_id: null,
    facility_id: null,
    visited_at: "2026-05-01T10:00:00Z",
    notes: "Offline home visit",
    sync_state: "Queued",
    created_at: "2026-05-01T10:00:00Z",
    updated_at: "2026-05-01T10:00:00Z",
  };
  onlineGetHousehold.mockRejectedValue(new Error("offline"));
  const repo = {
    getHousehold: vi.fn(async () => queuedHousehold),
    listPeopleByHousehold: vi.fn(async () => [queuedPerson]),
    listVisitsByHousehold: vi.fn(async () => [queuedVisit]),
  } as unknown as LocalRepository;

  render(
    <AppLockContext.Provider value={{ repository: repo, syncNow: vi.fn(async () => {}), requestLogout: vi.fn(async () => {}) }}>
      <HouseholdPage householdId={queuedHousehold.id} />
    </AppLockContext.Provider>,
  );

  expect(await screen.findByRole("heading", { name: "Visits" })).toBeTruthy();
  expect(screen.getByText("Offline home visit")).toBeTruthy();
  expect(screen.getAllByText("Queued").length).toBeGreaterThanOrEqual(3);
});
