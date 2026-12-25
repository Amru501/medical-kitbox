import type { components } from "../api/schema";

export type ReadingType = "pulse" | "spo2" | "temperature" | "glucose" | "muac";
export type Person = components["schemas"]["PersonRead"];
export type ReadingPolicy = { unit: string | null; minimum: number | null; maximum: number | null };
export type ClinicalPolicy = {
  readings: Record<ReadingType, ReadingPolicy>;
  muac: { minimumAgeYears: number | null; maximumAgeYears: number | null; pregnancyEligible: boolean | null };
  urgent: Partial<Record<ReadingType, { below?: number; above?: number }>>;
};

// TODO(doctor review): Copy approved units and plausible ranges from the backend when available.
export const clinicalPolicy: ClinicalPolicy = {
  readings: {
    pulse: { unit: null, minimum: null, maximum: null },
    spo2: { unit: null, minimum: null, maximum: null },
    temperature: { unit: null, minimum: null, maximum: null },
    glucose: { unit: null, minimum: null, maximum: null },
    muac: { unit: null, minimum: null, maximum: null },
  },
  // TODO(doctor review): The backend does not expose an approved MUAC eligibility rule yet.
  muac: { minimumAgeYears: null, maximumAgeYears: null, pregnancyEligible: null },
  // TODO(doctor-supplied): Add approved urgent thresholds here when available.
  urgent: {},
};

export const readingTypes: ReadingType[] = ["pulse", "spo2", "temperature", "glucose", "muac"];

export function policyReady(policy: ReadingPolicy): boolean {
  return Boolean(policy.unit) && policy.minimum !== null && policy.maximum !== null &&
    Number.isFinite(policy.minimum) && Number.isFinite(policy.maximum) && policy.minimum <= policy.maximum;
}

export function muacEligible(person: { date_of_birth: string; is_pregnant?: boolean | null }, at: Date,
  policy: ClinicalPolicy = clinicalPolicy): boolean {
  const rule = policy.muac;
  if (rule.minimumAgeYears === null || rule.maximumAgeYears === null || rule.pregnancyEligible === null) return false;
  const birth = new Date(person.date_of_birth + "T00:00:00Z");
  if (!Number.isFinite(birth.getTime()) || birth > at) return false;
  let age = at.getUTCFullYear() - birth.getUTCFullYear();
  if (at.getUTCMonth() < birth.getUTCMonth() ||
      (at.getUTCMonth() === birth.getUTCMonth() && at.getUTCDate() < birth.getUTCDate())) age--;
  return (age >= rule.minimumAgeYears && age <= rule.maximumAgeYears) ||
    (rule.pregnancyEligible && person.is_pregnant === true);
}

export function isUrgent(type: ReadingType, value: number, policy: ClinicalPolicy = clinicalPolicy): boolean {
  const rule = policy.urgent[type];
  const range = policy.readings[type];
  return Boolean(rule && policyReady(range) && Number.isFinite(value) &&
    value >= range.minimum! && value <= range.maximum! &&
    ((rule.below !== undefined && value < rule.below) || (rule.above !== undefined && value > rule.above)));
}

