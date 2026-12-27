import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { clearPatientSession, IDLE_TIMEOUT_MS, verifyEmailLink } from "../auth/session";
import type { PatientFamilyResponse, PatientVisitSummary } from "./patientApi";

const mockFetchFamily = vi.fn();
const mockFetchVisits = vi.fn();

vi.mock("./patientApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./patientApi")>();
  return {
    ...actual,
    fetchFamily: () => mockFetchFamily(),
    fetchPersonVisits: (id: string) => mockFetchVisits(id),
  };
});

vi.mock("../auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../auth/session")>();
  return {
    ...actual,
    verifyEmailLink: vi.fn(async () => {}),
    requestEmailLink: vi.fn(async () => {}),
  };
});

const family: PatientFamilyResponse = {
  house_name: "Mango House",
  village_or_ward: "East Ward",
  members: [
    {
      id: "p1",
      full_name: "Asha Synthetic",
      relationship_to_head: "self",
      status: "active",
      is_head: true,
    },
  ],
};

const visits: PatientVisitSummary[] = [
  {
    visit_id: "v1",
    visited_at: "2026-05-10T09:00:00Z",
    review_status: "reviewed",
    doctor_note: "Please drink clean water and come back for the next check.",
    follow_up_date: "2026-06-15",
    readings: [
      {
        type: "pulse",
        value: "72",
        value_secondary: null,
        unit: "bpm-test",
        glucose_context: null,
        measured_at: "2026-05-10T09:05:00Z",
      },
      {
        type: "glucose",
        value: "102",
        value_secondary: null,
        unit: "mg/dL-test",
        glucose_context: "fasting",
        measured_at: "2026-05-10T09:06:00Z",
      },
    ],
  },
];

afterEach(() => {
  cleanup();
  clearPatientSession();
  window.location.hash = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("patient-web app", () => {
  it("consumes email-link token from URL fragment, clears the URL, and shows family + visits with no diagnosis labels", async () => {
    mockFetchFamily.mockResolvedValue(family);
    mockFetchVisits.mockResolvedValue(visits);
    window.location.hash = "#token=synthetic-one-time-token";

    render(<App />);

    await waitFor(() => {
      expect(verifyEmailLink).toHaveBeenCalledWith("synthetic-one-time-token");
    });
    expect(window.location.hash).toBe("");
    expect(await screen.findByText("Asha Synthetic")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Asha Synthetic/i }));
    expect(await screen.findByText("Visit on 2026-05-10")).toBeTruthy();
    expect(screen.getByText("Reviewed by a doctor")).toBeTruthy();
    expect(screen.getByText("Please drink clean water and come back for the next check.")).toBeTruthy();
    expect(screen.getByText("72")).toBeTruthy();
    expect(screen.getByText("bpm-test")).toBeTruthy();
    expect(screen.getByText("Blood sugar (glucose) (before eating)")).toBeTruthy();
    expect(screen.getByText("102")).toBeTruthy();
    expect(screen.getByText("mg/dL-test")).toBeTruthy();
    expect(screen.getByText("These numbers are measurements only. They are not a diagnosis.")).toBeTruthy();

    // No range/diagnosis labels or doctor-only wording.
    const bodyText = document.body.textContent?.toLowerCase() ?? "";
    expect(/\b(high|low|normal|abnormal|borderline|urgent|symptoms|referral)\b/.test(bodyText)).toBe(false);
  });

  it("signs out automatically after 10 minutes of inactivity", async () => {
    vi.useFakeTimers();
    mockFetchFamily.mockResolvedValue(family);
    window.location.hash = "#token=synthetic-timeout-token";

    render(<App />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("heading", { name: "Your family" })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(IDLE_TIMEOUT_MS);
    });
    expect(screen.getByText(/no activity for 10 minutes/i)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "My family health records" })).toBeTruthy();
  });
});
