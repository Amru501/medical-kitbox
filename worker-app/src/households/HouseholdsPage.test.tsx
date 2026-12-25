import { fireEvent, render, screen, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";

const { fetchAllHouseholds } = vi.hoisted(() => ({
  fetchAllHouseholds: vi.fn(),
}));

vi.mock("./householdApi", () => ({
  fetchAllHouseholds,
}));

import HouseholdsPage from "./HouseholdsPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("shows loading then the empty state", async () => {
  fetchAllHouseholds.mockResolvedValue([]);
  render(<HouseholdsPage />);
  expect(screen.getByRole("status").textContent).toBe("Loading households…");
  await waitFor(() => {
    expect(screen.getByText("No households assigned yet.")).toBeTruthy();
  });
});

test("filters the list by house name", async () => {
  fetchAllHouseholds.mockResolvedValue([
    {
      id: "00000000-0000-4000-8000-000000000010",
      house_name: "Synthetic House",
      building_number: "S-101",
      village_or_ward: "North Ward",
      primary_facility_id: "00000000-0000-4000-8000-000000000002",
      consent_recorded_at: null,
      head_person_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "00000000-0000-4000-8000-000000000011",
      house_name: "Other House",
      building_number: "B-2",
      village_or_ward: "South Ward",
      primary_facility_id: "00000000-0000-4000-8000-000000000002",
      consent_recorded_at: null,
      head_person_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ]);
  render(<HouseholdsPage />);
  await screen.findByText("Synthetic House");
  fireEvent.change(screen.getByLabelText("Search by house name, building number, or village"), {
    target: { value: "north" },
  });
  expect(screen.getByText("Synthetic House")).toBeTruthy();
  expect(screen.queryByText("Other House")).toBeNull();
});
