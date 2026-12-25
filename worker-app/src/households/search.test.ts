import { expect, test } from "vitest";
import { matchesHouseholdSearch, type HouseholdSummary } from "./search";

const household: HouseholdSummary = {
  id: "00000000-0000-4000-8000-000000000010",
  house_name: "Synthetic House",
  building_number: "S-101",
  village_or_ward: "North Ward",
  primary_facility_id: "00000000-0000-4000-8000-000000000002",
  consent_recorded_at: null,
  head_person_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

test("matches house name, building number, or village", () => {
  expect(matchesHouseholdSearch(household, "synthetic")).toBe(true);
  expect(matchesHouseholdSearch(household, "s-101")).toBe(true);
  expect(matchesHouseholdSearch(household, "north")).toBe(true);
  expect(matchesHouseholdSearch(household, "missing")).toBe(false);
  expect(matchesHouseholdSearch(household, "  ")).toBe(true);
});
