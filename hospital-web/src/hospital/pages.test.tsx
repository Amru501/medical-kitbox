import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HouseholdPage from "./HouseholdPage";
import PersonPage from "./PersonPage";
import {
  buildReadingRows,
  type HealthProfileSnapshot,
  type HouseholdDetail,
  type HospitalVisitItem,
  type ObservationRead,
  type PersonRead,
  type PersonVisitItem,
  type TrendPoint,
} from "./hospitalApi";

const mockFetchHouseholdDetail = vi.fn();
const mockFetchAllHospitalVisits = vi.fn();
const mockFetchProfileHistory = vi.fn();
const mockFetchPersonVisits = vi.fn();
const mockFetchPersonTrends = vi.fn();

vi.mock("./hospitalApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./hospitalApi")>();
  return {
    ...actual,
    fetchHouseholdDetail: (id: string) => mockFetchHouseholdDetail(id),
    fetchAllHospitalVisits: () => mockFetchAllHospitalVisits(),
    fetchPersonHealthProfileHistory: (id: string) => mockFetchProfileHistory(id),
    fetchPersonVisits: (id: string) => mockFetchPersonVisits(id),
    fetchPersonTrends: (id: string, type: string) => mockFetchPersonTrends(id, type),
  };
});

const personActive: PersonRead = {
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
};

const personMoved: PersonRead = {
  ...personActive,
  id: "p2",
  full_name: "Rohan Synthetic",
  relationship_to_head: "brother",
  status: "moved",
  status_date: "2026-02-15",
};

const householdDetail: HouseholdDetail = {
  id: "h1",
  house_name: "River View",
  building_number: "12A",
  village_or_ward: "North Ward",
  primary_facility_id: "f1",
  consent_recorded_at: "2026-01-01T00:00:00Z",
  head_person_id: "p1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  people: [personActive, personMoved],
};

const householdVisits: HospitalVisitItem[] = [
  {
    id: "v1",
    household_id: "h1",
    worker_id: "w1",
    visited_at: "2026-05-01T09:00:00Z",
    review_status: "needs_follow_up",
    review_follow_up_date: "2026-06-01",
    review_referral_flag: true,
  },
];

const obsOriginal: ObservationRead = {
  id: "o1",
  encounter_id: "e1",
  type: "glucose",
  value: "120",
  value_secondary: null,
  unit: "test-unit",
  glucose_context: "fasting",
  measured_at: "2026-05-01T09:05:00Z",
  source: "manual",
  device_id: null,
  client_id: "c1",
  amends_id: null,
  created_at: "2026-05-01T09:05:00Z",
};

const obsAmendment: ObservationRead = {
  ...obsOriginal,
  id: "o2",
  value: "112",
  measured_at: "2026-05-01T09:10:00Z",
  client_id: "c2",
  amends_id: "o1",
  created_at: "2026-05-01T09:10:00Z",
};

const personVisits: PersonVisitItem[] = [
  {
    visit: {
      id: "v1",
      household_id: "h1",
      worker_id: "w1",
      facility_id: "f1",
      visited_at: "2026-05-01T09:00:00Z",
      notes: null,
    },
    encounter: {
      id: "e1",
      visit_id: "v1",
      person_id: "p1",
      symptoms_text: "Fatigue",
      medicine_changes: "None",
      referral_flag: true,
      follow_up_date: "2026-06-01",
      observations: [obsOriginal, obsAmendment],
    },
  },
];

const profileHistory: HealthProfileSnapshot[] = [
  {
    person_id: "p1",
    version: 2,
    created_at: "2026-04-01T00:00:00Z",
    conditions: ["Condition B"],
    medicines: [{ name: "Med A", dose_as_told: "1 daily", start_date: "2026-03-01" }],
    allergies: ["Allergy X"],
    past_surgeries_or_hospital_stays: [],
    family_history: [{ condition: "Condition F", relationship: "mother" }],
    tobacco_habits: null,
    alcohol_habits: null,
    disability: null,
    notes_for_doctor: "Updated synthetic note",
  },
  {
    person_id: "p1",
    version: 1,
    created_at: "2026-01-01T00:00:00Z",
    conditions: ["Condition A"],
    medicines: [],
    allergies: [],
    past_surgeries_or_hospital_stays: [],
    family_history: [],
    tobacco_habits: null,
    alcohol_habits: null,
    disability: null,
    notes_for_doctor: "Initial synthetic note",
  },
];

const pulseTrend: TrendPoint[] = [
  { observation_id: "t1", measured_at: "2026-03-01T00:00:00Z", value: "70", value_secondary: null, unit: "bpm-test" },
  { observation_id: "t2", measured_at: "2026-05-01T00:00:00Z", value: "74", value_secondary: null, unit: "bpm-test" },
];

const bpTrend: TrendPoint[] = [
  { observation_id: "b1", measured_at: "2026-03-01T00:00:00Z", value: "118", value_secondary: "78", unit: "mmHg-test" },
  { observation_id: "b2", measured_at: "2026-05-01T00:00:00Z", value: "122", value_secondary: "80", unit: "mmHg-test" },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("buildReadingRows", () => {
  it("keeps original readings and links amendments back to the original value", () => {
    const rows = buildReadingRows([obsAmendment, obsOriginal]);
    expect(rows).toHaveLength(2);
    expect(rows[0].observation.id).toBe("o1");
    expect(rows[0].amendedByIds).toEqual(["o2"]);
    expect(rows[1].observation.id).toBe("o2");
    expect(rows[1].original?.value).toBe("120");
  });
});

describe("HouseholdPage", () => {
  it("renders household metadata, active and former members, and visit list", async () => {
    mockFetchHouseholdDetail.mockResolvedValue(householdDetail);
    mockFetchAllHospitalVisits.mockResolvedValue(householdVisits);
    const onSelectPerson = vi.fn();

    render(<HouseholdPage householdId="h1" onBack={vi.fn()} onSelectPerson={onSelectPerson} />);

    expect(await screen.findByRole("heading", { name: "River View" })).toBeTruthy();
    expect(screen.getByText("Active members (1)")).toBeTruthy();
    expect(screen.getByText("Moved or deceased members (1)")).toBeTruthy();
    expect(screen.getByText("Head")).toBeTruthy();
    expect(screen.getByText("Moved (2026-02-15)")).toBeTruthy();
    expect(screen.getByText("Needs follow-up")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Meera Synthetic" }));
    expect(onSelectPerson).toHaveBeenCalledWith(personActive);
  });
});

describe("PersonPage", () => {
  it("shows profile history, visits, readings with original visible on amendments, and trend charts by type", async () => {
    mockFetchProfileHistory.mockResolvedValue(profileHistory);
    mockFetchPersonVisits.mockResolvedValue(personVisits);
    mockFetchPersonTrends.mockImplementation(async (_id: string, type: string) =>
      type === "blood_pressure" ? bpTrend : type === "pulse" ? pulseTrend : [],
    );

    render(<PersonPage person={personActive} onBack={vi.fn()} />);

    expect(await screen.findByRole("heading", { name: "Meera Synthetic" })).toBeTruthy();

    // Health profile history renders both versions newest first.
    expect(await screen.findByText("Version 2")).toBeTruthy();
    expect(screen.getByText("Version 1")).toBeTruthy();
    expect(screen.getByText("Condition B")).toBeTruthy();
    expect(screen.getByText("Condition A")).toBeTruthy();
    expect(screen.getByText("Allergy X")).toBeTruthy();

    // Readings table shows both original and amended rows, and amendment explicitly shows original value.
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.getByText("112")).toBeTruthy();
    expect(screen.getByText("Original (amended later)")).toBeTruthy();
    expect(screen.getByText("Amended")).toBeTruthy();
    expect(screen.getByText(/Original: 120 test-unit/)).toBeTruthy();

    // Initial pulse trend chart renders.
    expect(await screen.findByRole("img", { name: "Pulse trend chart in bpm-test" })).toBeTruthy();

    // Switching tab loads blood_pressure trend chart with primary/secondary values.
    fireEvent.click(screen.getByRole("tab", { name: "Blood pressure" }));
    await waitFor(() => {
      expect(screen.getByRole("img", { name: "Blood pressure trend chart in mmHg-test" })).toBeTruthy();
    });
    expect(screen.getByText("118/78")).toBeTruthy();
    expect(screen.getByText("122/80")).toBeTruthy();

    // Ensure no diagnostic labels appear anywhere in the person view.
    const text = document.body.textContent?.toLowerCase() ?? "";
    expect(/\b(high|low|normal|abnormal)\b/.test(text)).toBe(false);
  });
});
