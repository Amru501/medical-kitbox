import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "./DashboardPage";
import HouseholdsPage from "./HouseholdsPage";
import { buildHouseholdRows, distinctVillages, filterHouseholds, type HouseholdSummary, type HospitalVisitItem } from "./hospitalApi";

const mockGetDashboard = vi.fn();
const mockGetHouseholds = vi.fn();
const mockGetVisits = vi.fn();

vi.mock("./hospitalApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./hospitalApi")>();
  return {
    ...actual,
    fetchDashboardCounts: () => mockGetDashboard(),
    fetchAllHouseholds: () => mockGetHouseholds(),
    fetchAllHospitalVisits: () => mockGetVisits(),
  };
});

const households: HouseholdSummary[] = [
  {
    id: "h1",
    house_name: "River View",
    building_number: "12A",
    village_or_ward: "North Ward",
    primary_facility_id: "f1",
    consent_recorded_at: "2026-01-01T00:00:00Z",
    head_person_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "h2",
    house_name: "Green Terrace",
    building_number: "44B",
    village_or_ward: "East Village",
    primary_facility_id: "f1",
    consent_recorded_at: null,
    head_person_id: null,
    created_at: "2026-01-02T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  },
  {
    id: "h3",
    house_name: "Cedar Cottage",
    building_number: "9",
    village_or_ward: "North Ward",
    primary_facility_id: "f1",
    consent_recorded_at: null,
    head_person_id: null,
    created_at: "2026-01-03T00:00:00Z",
    updated_at: "2026-01-03T00:00:00Z",
  },
];

const visits: HospitalVisitItem[] = [
  {
    id: "v1",
    household_id: "h1",
    worker_id: "w1",
    visited_at: "2026-03-01T10:00:00Z",
    review_status: "reviewed",
    review_follow_up_date: null,
    review_referral_flag: false,
  },
  {
    id: "v2",
    household_id: "h1",
    worker_id: "w1",
    visited_at: "2026-05-01T10:00:00Z",
    review_status: "pending",
    review_follow_up_date: null,
    review_referral_flag: false,
  },
  {
    id: "v3",
    household_id: "h2",
    worker_id: "w1",
    visited_at: "2026-04-10T10:00:00Z",
    review_status: "needs_follow_up",
    review_follow_up_date: "2026-06-01",
    review_referral_flag: true,
  },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("hospitalApi helpers", () => {
  it("picks the latest visit status per household and filters correctly", () => {
    const rows = buildHouseholdRows(households, visits);
    expect(rows.map((r) => r.latest_review_status)).toEqual(["pending", "needs_follow_up", "no_visits"]);
    expect(distinctVillages(rows)).toEqual(["East Village", "North Ward"]);
    expect(filterHouseholds(rows, { search: "44b", village: "", status: "all" }).map((r) => r.id)).toEqual(["h2"]);
    expect(filterHouseholds(rows, { search: "", village: "North Ward", status: "no_visits" }).map((r) => r.id)).toEqual(["h3"]);
  });
});

describe("DashboardPage", () => {
  it("shows review status counts and opens households filtered by clicked status", async () => {
    mockGetDashboard.mockResolvedValue({ pending: 4, reviewed: 7, needs_follow_up: 2 });
    const onOpen = vi.fn();
    render(<DashboardPage onOpenHouseholds={onOpen} />);

    expect(await screen.findByText("4")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("13")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Needs follow-up/i }));
    expect(onOpen).toHaveBeenCalledWith("needs_follow_up");
  });

  it("shows an alert when the dashboard request fails", async () => {
    mockGetDashboard.mockRejectedValue(new Error("boom"));
    render(<DashboardPage onOpenHouseholds={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("HouseholdsPage", () => {
  it("filters households by search text, village, and review status", async () => {
    mockGetHouseholds.mockResolvedValue(households);
    mockGetVisits.mockResolvedValue(visits);
    render(<HouseholdsPage />);

    expect(await screen.findByText("River View")).toBeTruthy();
    expect(screen.getByText("Green Terrace")).toBeTruthy();
    expect(screen.getByText("Cedar Cottage")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Village or ward"), { target: { value: "North Ward" } });
    await waitFor(() => {
      expect(screen.queryByText("Green Terrace")).toBeNull();
    });
    expect(screen.getByText("River View")).toBeTruthy();
    expect(screen.getByText("Cedar Cottage")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Review status"), { target: { value: "pending" } });
    expect(screen.getByText("River View")).toBeTruthy();
    expect(screen.queryByText("Cedar Cottage")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search households"), { target: { value: "missing" } });
    expect(screen.getByText("No households match your filters.")).toBeTruthy();
  });
});
