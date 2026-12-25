import { describe, expect, test } from "vitest";
import { clinicalPolicy, isUrgent, muacEligible, type ClinicalPolicy } from "./clinicalPolicy";
import { emptyEncounter, type VisitDraft } from "./types";
import { readingKey, urgentReadings, validateVisit } from "./visitValidation";

// Synthetic rules used only to exercise validation. They are not clinical values.
const policy: ClinicalPolicy = structuredClone(clinicalPolicy);
policy.readings.pulse = { unit: "test-unit", minimum: 1, maximum: 10 };
policy.readings.glucose = { unit: "test-glucose", minimum: 1, maximum: 10 };
policy.muac = { minimumAgeYears: 2, maximumAgeYears: 5, pregnancyEligible: true };
policy.urgent = { pulse: { above: 8 } };

function draft(): VisitDraft {
  return {
    householdId: "house", people: [{ id: "person", date_of_birth: "2022-01-01", is_pregnant: null } as VisitDraft["people"][number]],
    presentIds: ["person"], newMembers: [], events: [], visitedAt: "2025-01-01T00:00:00Z",
    encounters: { person: { ...emptyEncounter(), readings: {} } },
  };
}

describe("visit validation", () => {
  test("checks range and requires glucose context only when entered", () => {
    const value = draft();
    value.encounters.person.readings = { pulse: { value: "11", context: "", measuredAt: value.visitedAt },
      glucose: { value: "4", context: "", measuredAt: value.visitedAt } };
    expect(validateVisit(value, policy)).toEqual({
      [readingKey("person", "pulse")]: "range", [readingKey("person", "glucose")]: "context",
    });
    value.encounters.person.readings = { pulse: { value: "9", context: "", measuredAt: value.visitedAt },
      glucose: { value: "4", context: "fasting", measuredAt: value.visitedAt } };
    expect(validateVisit(value, policy)).toEqual({});
    expect(urgentReadings(value, policy)).toEqual([readingKey("person", "pulse")]);
  });
  test("keeps unconfigured readings and MUAC unavailable", () => {
    const value = draft();
    value.encounters.person.readings = { pulse: { value: "2", context: "", measuredAt: value.visitedAt },
      muac: { value: "2", context: "", measuredAt: value.visitedAt } };
    expect(validateVisit(value)[readingKey("person", "pulse")]).toBe("policyPending");
    expect(validateVisit(value)[readingKey("person", "muac")]).toBe("muacIneligible");
    expect(muacEligible(value.people[0], new Date(value.visitedAt), policy)).toBe(true);
    expect(isUrgent("pulse", 9)).toBe(false);
  });
});

