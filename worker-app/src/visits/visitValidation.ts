import { clinicalPolicy, isUrgent, muacEligible, policyReady, readingTypes,
  type ClinicalPolicy, type ReadingType } from "./clinicalPolicy";
import type { VisitDraft } from "./types";
import { emptyEncounter } from "./types";

export type ReadingErrors = Record<string, string>;
export const readingKey = (personId: string, type: ReadingType) => personId + ":" + type;

export function validateVisit(draft: VisitDraft, policy: ClinicalPolicy = clinicalPolicy): ReadingErrors {
  const errors: ReadingErrors = {};
  const people = [...draft.people.map(p => ({ id: p.id, person: p })),
    ...draft.newMembers.map(m => ({ id: m.localId, person: m.person }))];
  for (const id of draft.presentIds) {
    const person = people.find(p => p.id === id)?.person;
    const encounter = draft.encounters[id] ?? emptyEncounter();
    for (const type of readingTypes) {
      const reading = encounter.readings[type];
      if (!reading?.value.trim()) continue;
      const key = readingKey(id, type);
      const rule = policy.readings[type];
      if (type === "muac" && (!person || !muacEligible(person, new Date(draft.visitedAt), policy))) {
        errors[key] = "muacIneligible";
      } else if (!policyReady(rule)) {
        errors[key] = "policyPending";
      } else if (!Number.isFinite(Number(reading.value))) {
        errors[key] = "number";
      } else if (!reading.measuredAt || !Number.isFinite(Date.parse(reading.measuredAt))) {
        errors[key] = "time";
      } else if (Number(reading.value) < rule.minimum! || Number(reading.value) > rule.maximum!) {
        errors[key] = "range";
      } else if (type === "glucose" && !reading.context) {
        errors[key] = "context";
      }
    }
  }
  return errors;
}

export function urgentReadings(draft: VisitDraft, policy: ClinicalPolicy = clinicalPolicy): string[] {
  return draft.presentIds.flatMap(id => readingTypes.flatMap(type => {
    const value = draft.encounters[id]?.readings[type]?.value;
    return value?.trim() && isUrgent(type, Number(value), policy) ? [readingKey(id, type)] : [];
  }));
}

