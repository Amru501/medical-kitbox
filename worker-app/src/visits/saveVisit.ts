import { api } from "../api/client";
import { ApiError, NetworkError, runApi, throwIfApiFailed } from "../api/errors";
import { createPerson } from "../households/householdApi";
import type { components } from "../api/schema";
import { clinicalPolicy, readingTypes, type ReadingType } from "./clinicalPolicy";
import { emptyEncounter, type VisitDraft } from "./types";
import { readingKey, validateVisit, type ReadingErrors } from "./visitValidation";

type EncounterInput = components["schemas"]["EncounterCreateInput"];
type ObservationInput = NonNullable<EncounterInput["observations"]>[number];
export type PreparedVisit = {
  draft: VisitDraft;
  encounters: EncounterInput[];
};
export type SaveProgress = {
  people: Record<string, string>;
  visitId: string | null;
  complete: boolean;
  uncertain: string | null;
};
export const newSaveProgress = (): SaveProgress => ({ people: {}, visitId: null, complete: false, uncertain: null });

export class VisitValidationError extends Error {
  constructor(public fields: ReadingErrors) { super("visit_validation"); }
}

// Client IDs are fixed when the worker opens review.
export function prepareVisit(draft: VisitDraft, makeId: () => string = () => crypto.randomUUID()): PreparedVisit {
  const errors = validateVisit(draft);
  if (Object.keys(errors).length) throw new VisitValidationError(errors);
  const encounters: EncounterInput[] = draft.presentIds.map(personId => {
    const entry = draft.encounters[personId] ?? emptyEncounter();
    const observations: ObservationInput[] = [];
    for (const type of readingTypes) {
      const reading = entry.readings[type];
      if (!reading?.value.trim()) continue;
      const common = {
        unit: clinicalPolicy.readings[type].unit!, measured_at: new Date(reading.measuredAt).toISOString(),
        source: "manual" as const, client_id: makeId(), value: Number(reading.value),
      };
      if (type === "glucose") {
        if (!reading.context) throw new VisitValidationError({ [readingKey(personId, type)]: "context" });
        observations.push({ ...common, type, glucose_context: reading.context });
      } else {
        observations.push({ ...common, type });
      }
    }
    return {
      person_id: personId, symptoms_text: entry.symptoms.trim() || null,
      medicine_changes: entry.medicineChanges.trim() || null, referral_flag: entry.referral,
      follow_up_date: entry.followUp || null, observations,
    };
  });
  return { draft, encounters };
}

function fieldErrors(error: unknown, encounters: EncounterInput[]): ReadingErrors {
  if (!error || typeof error !== "object" || !("detail" in error)) return {};
  if (typeof error.detail === "string" && error.detail.toLowerCase().includes("muac")) {
    return Object.fromEntries(encounters.filter(e => e.observations?.some(o => o.type === "muac"))
      .map(e => [readingKey(e.person_id, "muac"), "muacIneligible"]));
  }
  if (!Array.isArray(error.detail)) return {};
  const result: ReadingErrors = {};
  for (const issue of error.detail) {
    if (!issue || !Array.isArray(issue.loc)) continue;
    const loc = issue.loc as (string | number)[];
    const index = loc.findIndex(part => part === "observations");
    if (index < 1 || typeof loc[index + 1] !== "number") continue;
    const personIndex = loc.find(part => typeof part === "number");
    if (typeof personIndex !== "number") continue;
    const encounter = encounters[personIndex];
    const obs = encounter?.observations?.[loc[index + 1] as number];
    if (!obs) continue;
    const message = String(issue.msg ?? "").toLowerCase();
    result[readingKey(encounter.person_id, obs.type as ReadingType)] =
      message.includes("not configured") || message.includes("not enabled") ? "policyPending" :
      message.includes("unit") ? "unit" : message.includes("range") ? "range" : "invalid";
  }
  return result;
}

async function step<T>(progress: SaveProgress, phase: string, work: () => Promise<T>): Promise<T> {
  try {
    return await runApi(work);
  } catch (error) {
    if (error instanceof NetworkError || (error instanceof ApiError && error.status >= 500)) {
      progress.uncertain = phase;
    }
    throw error;
  }
}

// The API currently creates the visit and encounters in separate transactions.
// Keep acknowledged IDs in memory so a retry resumes at the unfinished step.
export async function saveVisit(prepared: PreparedVisit, progress: SaveProgress): Promise<SaveProgress> {
  if (progress.uncertain) throw new Error("save_outcome_uncertain");
  if (progress.complete) return progress;
  const { draft } = prepared;
  for (const member of draft.newMembers) {
    if (progress.people[member.localId]) continue;
    const saved = await step(progress, "member:" + member.localId, () => createPerson(draft.householdId, member.person));
    progress.people[member.localId] = saved.id;
  }
  const resolve = (id: string) => progress.people[id] ?? id;
  if (!progress.visitId) {
    const events = [
      ...draft.events.map(e => ({ person_id: resolve(e.personId), event_type: e.eventType, event_date: e.eventDate })),
      ...draft.newMembers.map(m => ({ person_id: resolve(m.localId), event_type: m.eventType, event_date: m.eventDate })),
    ];
    const visit = await step(progress, "visit", async () => {
      const { data, error, response } = await api.POST("/api/v1/visits", { body: {
        household_id: draft.householdId, visited_at: draft.visitedAt,
        people_present: draft.presentIds.map(resolve), changes_since_last_time: events,
      } });
      throwIfApiFailed(response, error);
      if (!data) throw new ApiError(500, "");
      return data;
    });
    progress.visitId = visit.id;
  }
  if (prepared.encounters.length) {
    await step(progress, "encounters", async () => {
      const { data, error, response } = await api.POST("/api/v1/visits/{visit_id}/encounters", {
        params: { path: { visit_id: progress.visitId! } },
        body: prepared.encounters.map(e => ({ ...e, person_id: resolve(e.person_id) })),
      });
      if (response.status === 422) {
        const fields = fieldErrors(error, prepared.encounters);
        if (Object.keys(fields).length) throw new VisitValidationError(fields);
      }
      throwIfApiFailed(response, error);
      if (!data) throw new ApiError(500, "");
    });
  }
  progress.complete = true;
  return progress;
}

