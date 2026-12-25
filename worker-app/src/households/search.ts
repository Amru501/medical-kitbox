import type { components } from "../api/schema";

export type HouseholdSummary = components["schemas"]["HouseholdSummary"];

export function matchesHouseholdSearch(household: HouseholdSummary, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return true;
  }
  return [household.house_name, household.building_number, household.village_or_ward].some((value) =>
    value.toLowerCase().includes(needle),
  );
}
