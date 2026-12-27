import { api } from "../api/client";
import type { components } from "../api/schema";

export type PatientFamilyResponse = components["schemas"]["PatientFamilyResponse"];
export type PatientMemberSummary = components["schemas"]["PatientMemberSummary"];
export type PatientVisitSummary = components["schemas"]["PatientVisitSummary"];
export type PatientReading = components["schemas"]["PatientReading"];
export type ReviewStatus = components["schemas"]["ReviewStatus"];

export const READING_NAMES: Record<PatientReading["type"], string> = {
  pulse: "Pulse",
  spo2: "Oxygen (SpO₂)",
  temperature: "Temperature",
  glucose: "Blood sugar (glucose)",
  muac: "Arm measurement (MUAC)",
  blood_pressure: "Blood pressure",
};

export const GLUCOSE_CONTEXT_NAMES: Record<NonNullable<PatientReading["glucose_context"]>, string> = {
  fasting: "before eating",
  random: "any time",
  post_meal: "after eating",
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "Waiting for doctor review",
  reviewed: "Reviewed by a doctor",
  needs_follow_up: "Follow-up visit planned",
};

export function formatReadingValue(reading: Pick<PatientReading, "value" | "value_secondary">): string {
  const first = String(reading.value);
  if (reading.value_secondary !== null && reading.value_secondary !== undefined) {
    return `${first} / ${String(reading.value_secondary)}`;
  }
  return first;
}

export function formatSimpleDate(iso: string): string {
  return iso.slice(0, 10);
}

export async function fetchFamily(): Promise<PatientFamilyResponse> {
  const { data, response } = await api.GET("/api/v1/patient/family");
  if (!response.ok || !data) {
    throw new Error(response.status === 401 ? "session_expired" : "family_error");
  }
  return data;
}

export async function fetchPersonVisits(personId: string): Promise<PatientVisitSummary[]> {
  const { data, response } = await api.GET("/api/v1/patient/people/{person_id}/visits", {
    params: { path: { person_id: personId } },
  });
  if (!response.ok || !data) {
    throw new Error(response.status === 401 ? "session_expired" : "visits_error");
  }
  return data;
}
