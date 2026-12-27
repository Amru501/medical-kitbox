import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import VisitQueuePage from "./VisitQueuePage";
import VisitReviewPage from "./VisitReviewPage";
import type { HospitalVisitItem, ObservationRead, ReviewRead, VisitDetail } from "./hospitalApi";

const mockFetchVisitsByStatus = vi.fn();
const mockFetchAllHouseholds = vi.fn();
const mockFetchVisitDetail = vi.fn();
const mockFetchVisitReview = vi.fn();
const mockSubmitVisitReview = vi.fn();
const mockAmendObservation = vi.fn();

vi.mock("./hospitalApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./hospitalApi")>();
  return {
    ...actual,
    fetchVisitsByStatus: (status?: string) => mockFetchVisitsByStatus(status),
    fetchAllHouseholds: () => mockFetchAllHouseholds(),
    fetchVisitDetail: (id: string) => mockFetchVisitDetail(id),
    fetchVisitReview: (id: string) => mockFetchVisitReview(id),
    submitVisitReview: (id: string, payload: unknown) => mockSubmitVisitReview(id, payload),
    amendObservation: (id: string, payload: unknown) => mockAmendObservation(id, payload),
  };
});

const pendingVisit: HospitalVisitItem = {
  id: "v1",
  household_id: "h1",
  worker_id: "w1",
  visited_at: "2026-05-01T09:00:00Z",
  review_status: "pending",
  review_follow_up_date: null,
  review_referral_flag: false,
};

const originalObs: ObservationRead = {
  id: "o1",
  encounter_id: "e1",
  type: "pulse",
  value: "70",
  value_secondary: null,
  unit: "bpm-test",
  glucose_context: null,
  measured_at: "2026-05-01T09:05:00Z",
  source: "manual",
  device_id: null,
  client_id: "c1",
  amends_id: null,
  created_at: "2026-05-01T09:05:00Z",
};

const visitDetail: VisitDetail = {
  id: "v1",
  household_id: "h1",
  worker_id: "w1",
  facility_id: "f1",
  visited_at: "2026-05-01T09:00:00Z",
  notes: "Synthetic home visit",
  people_present: [
    {
      id: "p1",
      household_id: "h1",
      full_name: "Meera Synthetic",
      date_of_birth: "1992-04-12",
      sex: "female",
      relationship_to_head: "self",
      blood_group: "unknown",
      phone: null,
      email: null,
      email_verified_at: null,
      is_pregnant: false,
      status: "active",
      status_date: null,
      visible_to_head: true,
      notes_for_doctor: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  changes_since_last_time: [],
  encounters: [
    {
      id: "e1",
      visit_id: "v1",
      person_id: "p1",
      symptoms_text: "Mild headache",
      medicine_changes: "None",
      referral_flag: false,
      follow_up_date: null,
      observations: [originalObs],
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("VisitQueuePage", () => {
  it("loads pending visits by default and switches filter tabs", async () => {
    mockFetchVisitsByStatus.mockResolvedValue([pendingVisit]);
    mockFetchAllHouseholds.mockResolvedValue([
      {
        id: "h1",
        house_name: "River View",
        building_number: "12A",
        village_or_ward: "North Ward",
        primary_facility_id: "f1",
        consent_recorded_at: null,
        head_person_id: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    const onSelect = vi.fn();

    render(<VisitQueuePage onSelectVisit={onSelect} />);
    expect(await screen.findByText("River View (North Ward)")).toBeTruthy();
    expect(mockFetchVisitsByStatus).toHaveBeenCalledWith("pending");

    fireEvent.click(screen.getByRole("button", { name: "Open review" }));
    expect(onSelect).toHaveBeenCalledWith("v1");

    fireEvent.click(screen.getByRole("tab", { name: "Reviewed" }));
    await waitFor(() => {
      expect(mockFetchVisitsByStatus).toHaveBeenLastCalledWith("reviewed");
    });
  });
});

describe("VisitReviewPage", () => {
  it("submits review with advice, follow-up date, referral flag, and amends a reading while keeping original", async () => {
    mockFetchVisitDetail.mockResolvedValue(visitDetail);
    mockFetchVisitReview.mockResolvedValue(null);
    mockSubmitVisitReview.mockImplementation(async (_id: string, payload: Omit<ReviewRead, "id" | "visit_id" | "doctor_id" | "reviewed_at">) => ({
      id: "r1",
      visit_id: "v1",
      doctor_id: "d1",
      reviewed_at: "2026-05-02T10:00:00Z",
      ...payload,
    }));
    mockAmendObservation.mockResolvedValue({
      ...originalObs,
      id: "o2",
      value: "76",
      amends_id: "o1",
      client_id: "c2",
      created_at: "2026-05-02T10:05:00Z",
    });

    render(<VisitReviewPage visitId="v1" onBack={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Visit review" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Review status"), { target: { value: "needs_follow_up" } });
    fireEvent.change(screen.getByLabelText("Follow-up date"), { target: { value: "2026-06-15" } });
    fireEvent.change(screen.getByLabelText("Advice / review note"), { target: { value: "Synthetic follow-up instruction" } });
    fireEvent.click(screen.getByLabelText("Referral flag"));
    fireEvent.click(screen.getByRole("button", { name: "Save review" }));

    await waitFor(() => {
      expect(mockSubmitVisitReview).toHaveBeenCalledWith("v1", {
        status: "needs_follow_up",
        note: "Synthetic follow-up instruction",
        follow_up_date: "2026-06-15",
        referral_flag: true,
      });
    });
    expect(await screen.findByText("Review saved.")).toBeTruthy();

    // Quick mark reviewed action.
    fireEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => {
      expect(mockSubmitVisitReview).toHaveBeenLastCalledWith(
        "v1",
        expect.objectContaining({ status: "reviewed" }),
      );
    });

    // Amend reading and verify both original and amendment remain visible.
    fireEvent.click(screen.getByRole("button", { name: "Amend" }));
    fireEvent.change(screen.getByLabelText("Corrected value"), { target: { value: "76" } });
    fireEvent.click(screen.getByRole("button", { name: "Save amendment" }));

    await waitFor(() => {
      expect(mockAmendObservation).toHaveBeenCalledWith(
        "o1",
        expect.objectContaining({
          type: "pulse",
          value: 76,
          unit: "bpm-test",
          source: "manual",
        }),
      );
    });
    expect(await screen.findByText("76")).toBeTruthy();
    expect(screen.getByText("70")).toBeTruthy();
    expect(screen.getByText("Original (amended later)")).toBeTruthy();
    expect(screen.getByText("Amended")).toBeTruthy();
    expect(screen.getByText("Original: 70 bpm-test")).toBeTruthy();
  });
});
