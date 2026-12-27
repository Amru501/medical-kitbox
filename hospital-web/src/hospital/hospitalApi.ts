import { api } from "../api/client";
import type { components } from "../api/schema";

export type DashboardCounts = components["schemas"]["DashboardCounts"];
export type HouseholdSummary = components["schemas"]["HouseholdSummary"];
export type HouseholdDetail = components["schemas"]["HouseholdDetail"];
export type PersonRead = components["schemas"]["PersonRead"];
export type HealthProfileSnapshot = components["schemas"]["HealthProfileSnapshot"];
export type PersonVisitItem = components["schemas"]["PersonVisitItem"];
export type ObservationRead = components["schemas"]["ObservationRead"];
export type ObservationType = components["schemas"]["ObservationType"];
export type TrendPoint = components["schemas"]["TrendPoint"];
export type HospitalVisitItem = components["schemas"]["HospitalVisitItem"];
export type VisitDetail = components["schemas"]["VisitDetail"];
export type ReviewInput = components["schemas"]["ReviewInput"];
export type ReviewRead = components["schemas"]["ReviewRead"];
export type ReviewStatus = components["schemas"]["ReviewStatus"];
export type AdminUserRead = components["schemas"]["AdminUserRead"];
export type AdminUserCreate = components["schemas"]["AdminUserCreate"];
export type AdminUserPatch = components["schemas"]["AdminUserPatch"];
export type ConsentRead = components["schemas"]["ConsentRead"];
export type ConsentStatus = components["schemas"]["ConsentStatus"];
export type AuditLogPage = components["schemas"]["AuditLogPage"];
export type AuditLogItem = components["schemas"]["AuditLogItem"];
export type HouseholdStatusFilter = "all" | ReviewStatus | "no_visits";
export type AmendObservationInput = components["schemas"]["PulseObservationInput"]
  | components["schemas"]["Spo2ObservationInput"]
  | components["schemas"]["TemperatureObservationInput"]
  | components["schemas"]["GlucoseObservationInput"]
  | components["schemas"]["MuacObservationInput"]
  | components["schemas"]["BloodPressureObservationInput"];

export const OBSERVATION_TYPES: ObservationType[] = [
  "pulse",
  "spo2",
  "temperature",
  "glucose",
  "muac",
  "blood_pressure",
];

export const OBSERVATION_LABELS: Record<ObservationType, string> = {
  pulse: "Pulse",
  spo2: "SpO₂",
  temperature: "Temperature",
  glucose: "Glucose",
  muac: "MUAC",
  blood_pressure: "Blood pressure",
};

export type HouseholdRow = HouseholdSummary & {
  latest_review_status: ReviewStatus | "no_visits";
  last_visited_at: string | null;
};

export type ReadingRow = {
  observation: ObservationRead;
  original: ObservationRead | null;
  amendedByIds: string[];
};

export function formatReadingValue(obs: Pick<ObservationRead, "value" | "value_secondary">): string {
  const primary = String(obs.value);
  if (obs.value_secondary !== null && obs.value_secondary !== undefined) {
    return `${primary}/${String(obs.value_secondary)}`;
  }
  return primary;
}

export function formatDateTimeUtc(iso: string): string {
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

/**
 * Pair amendment observations with their original records so both remain visible.
 * Originals stay in the list in chronological order; amendments link back to them.
 */
export function buildReadingRows(observations: ObservationRead[]): ReadingRow[] {
  const byId = new Map(observations.map((obs) => [obs.id, obs]));
  const amendedBy = new Map<string, string[]>();
  for (const obs of observations) {
    if (obs.amends_id) {
      const list = amendedBy.get(obs.amends_id) ?? [];
      list.push(obs.id);
      amendedBy.set(obs.amends_id, list);
    }
  }
  return [...observations]
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at) || a.created_at.localeCompare(b.created_at))
    .map((observation) => ({
      observation,
      original: observation.amends_id ? (byId.get(observation.amends_id) ?? null) : null,
      amendedByIds: amendedBy.get(observation.id) ?? [],
    }));
}

export async function fetchHouseholdDetail(householdId: string): Promise<HouseholdDetail> {
  const { data, response } = await api.GET("/api/v1/households/{household_id}", {
    params: { path: { household_id: householdId } },
  });
  if (!response.ok || !data) {
    throw new Error(`household_${response.status}`);
  }
  return data;
}

export async function fetchPersonHealthProfileHistory(personId: string): Promise<HealthProfileSnapshot[]> {
  const { data, response } = await api.GET("/api/v1/people/{person_id}/health-profile/history", {
    params: { path: { person_id: personId } },
  });
  if (!response.ok || !data) {
    throw new Error(`health_profile_${response.status}`);
  }
  return data;
}

export async function fetchPersonVisits(personId: string): Promise<PersonVisitItem[]> {
  const { data, response } = await api.GET("/api/v1/people/{person_id}/visits", {
    params: { path: { person_id: personId } },
  });
  if (!response.ok || !data) {
    throw new Error(`person_visits_${response.status}`);
  }
  return data;
}

export async function fetchPersonTrends(personId: string, type: ObservationType): Promise<TrendPoint[]> {
  const { data, response } = await api.GET("/api/v1/people/{person_id}/trends", {
    params: { path: { person_id: personId }, query: { type } },
  });
  if (!response.ok || !data) {
    throw new Error(`trends_${response.status}`);
  }
  return data;
}

export async function fetchVisitsByStatus(status?: ReviewStatus): Promise<HospitalVisitItem[]> {
  const items: HospitalVisitItem[] = [];
  const limit = 100;
  let offset = 0;
  while (true) {
    const { data, response } = await api.GET("/api/v1/hospital/visits", {
      params: { query: { status, offset, limit } },
    });
    if (!response.ok || !data) {
      throw new Error(`visits_${response.status}`);
    }
    items.push(...data.items);
    if (items.length >= data.total || data.items.length < limit) break;
    offset += limit;
  }
  return items;
}

export async function fetchVisitDetail(visitId: string): Promise<VisitDetail> {
  const { data, response } = await api.GET("/api/v1/visits/{visit_id}", {
    params: { path: { visit_id: visitId } },
  });
  if (!response.ok || !data) {
    throw new Error(`visit_${response.status}`);
  }
  return data;
}

export async function fetchVisitReview(visitId: string): Promise<ReviewRead | null> {
  const { data, response } = await api.GET("/api/v1/visits/{visit_id}/review", {
    params: { path: { visit_id: visitId } },
  });
  if (response.status === 404) return null;
  if (!response.ok || !data) {
    throw new Error(`review_${response.status}`);
  }
  return data;
}

export async function submitVisitReview(visitId: string, payload: ReviewInput): Promise<ReviewRead> {
  const { data, response } = await api.POST("/api/v1/visits/{visit_id}/review", {
    params: { path: { visit_id: visitId } },
    body: payload,
  });
  if (!response.ok || !data) {
    throw new Error(`review_submit_${response.status}`);
  }
  return data;
}

function extractApiErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== "object") return fallback;
  const errObj = error as { detail?: unknown; error?: { message?: unknown } };
  if (Array.isArray(errObj.detail) && errObj.detail.length > 0) {
    const first = errObj.detail[0] as { msg?: unknown };
    if (typeof first?.msg === "string") return first.msg;
  }
  if (typeof errObj.detail === "string") return errObj.detail;
  if (typeof errObj.error?.message === "string") return errObj.error.message;
  return fallback;
}

export async function amendObservation(
  observationId: string,
  payload: AmendObservationInput,
): Promise<ObservationRead> {
  const { data, error, response } = await api.POST("/api/v1/observations/{observation_id}/amend", {
    params: { path: { observation_id: observationId } },
    body: payload,
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not amend reading (${response.status}).`));
  }
  return data;
}

export async function fetchAdminUsers(): Promise<AdminUserRead[]> {
  const { data, response } = await api.GET("/api/v1/admin/users");
  if (!response.ok || !data) {
    throw new Error(`admin_users_${response.status}`);
  }
  return data;
}

export async function createAdminUser(payload: AdminUserCreate): Promise<AdminUserRead> {
  const { data, error, response } = await api.POST("/api/v1/admin/users", {
    body: payload,
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not create user (${response.status}).`));
  }
  return data;
}

export async function updateAdminUser(userId: string, payload: AdminUserPatch): Promise<AdminUserRead> {
  const { data, error, response } = await api.PATCH("/api/v1/admin/users/{user_id}", {
    params: { path: { user_id: userId } },
    body: payload,
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not update user (${response.status}).`));
  }
  return data;
}

export async function fetchConsents(
  direction: "incoming" | "outgoing" | "all" = "all",
  status?: ConsentStatus,
): Promise<ConsentRead[]> {
  const { data, response } = await api.GET("/api/v1/consents", {
    params: { query: { direction, status } },
  });
  if (!response.ok || !data) {
    throw new Error(`consents_${response.status}`);
  }
  return data;
}

export async function approveConsent(consentId: string): Promise<ConsentRead> {
  const { data, error, response } = await api.POST("/api/v1/consents/{consent_id}/approve", {
    params: { path: { consent_id: consentId } },
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not approve request (${response.status}).`));
  }
  return data;
}

export async function rejectConsent(consentId: string): Promise<ConsentRead> {
  const { data, error, response } = await api.POST("/api/v1/consents/{consent_id}/reject", {
    params: { path: { consent_id: consentId } },
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not reject request (${response.status}).`));
  }
  return data;
}

export async function revokeConsent(consentId: string): Promise<ConsentRead> {
  const { data, error, response } = await api.POST("/api/v1/consents/{consent_id}/revoke", {
    params: { path: { consent_id: consentId } },
  });
  if (!response.ok || !data) {
    throw new Error(extractApiErrorMessage(error, `Could not revoke consent (${response.status}).`));
  }
  return data;
}

export async function fetchAuditLogs(offset = 0, limit = 50): Promise<AuditLogPage> {
  const { data, response } = await api.GET("/api/v1/audit-logs", {
    params: { query: { offset, limit } },
  });
  if (!response.ok || !data) {
    throw new Error(`audit_logs_${response.status}`);
  }
  return data;
}

export async function fetchDashboardCounts(): Promise<DashboardCounts> {
  const { data, response } = await api.GET("/api/v1/hospital/dashboard");
  if (!response.ok || !data) {
    throw new Error(`dashboard_${response.status}`);
  }
  return data;
}

export async function fetchAllHouseholds(): Promise<HouseholdSummary[]> {
  const items: HouseholdSummary[] = [];
  const limit = 100;
  let offset = 0;
  while (true) {
    const { data, response } = await api.GET("/api/v1/households", {
      params: { query: { offset, limit } },
    });
    if (!response.ok || !data) {
      throw new Error(`households_${response.status}`);
    }
    items.push(...data.items);
    if (items.length >= data.total || data.items.length < limit) break;
    offset += limit;
  }
  return items;
}

export async function fetchAllHospitalVisits(): Promise<HospitalVisitItem[]> {
  const items: HospitalVisitItem[] = [];
  const limit = 100;
  let offset = 0;
  while (true) {
    const { data, response } = await api.GET("/api/v1/hospital/visits", {
      params: { query: { offset, limit } },
    });
    if (!response.ok || !data) {
      throw new Error(`visits_${response.status}`);
    }
    items.push(...data.items);
    if (items.length >= data.total || data.items.length < limit) break;
    offset += limit;
  }
  return items;
}

export function buildHouseholdRows(
  households: HouseholdSummary[],
  visits: HospitalVisitItem[],
): HouseholdRow[] {
  const latestByHousehold = new Map<string, HospitalVisitItem>();
  for (const visit of visits) {
    const existing = latestByHousehold.get(visit.household_id);
    if (!existing || visit.visited_at > existing.visited_at) {
      latestByHousehold.set(visit.household_id, visit);
    }
  }
  return households.map((household) => {
    const latest = latestByHousehold.get(household.id);
    return {
      ...household,
      latest_review_status: latest ? latest.review_status : "no_visits",
      last_visited_at: latest ? latest.visited_at : null,
    };
  });
}

export function distinctVillages(rows: HouseholdRow[]): string[] {
  return [...new Set(rows.map((row) => row.village_or_ward))].sort((a, b) => a.localeCompare(b));
}

export function filterHouseholds(
  rows: HouseholdRow[],
  filters: { search: string; village: string; status: HouseholdStatusFilter },
): HouseholdRow[] {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.village && row.village_or_ward !== filters.village) return false;
    if (filters.status !== "all" && row.latest_review_status !== filters.status) return false;
    if (!query) return true;
    return (
      row.house_name.toLowerCase().includes(query) ||
      row.building_number.toLowerCase().includes(query) ||
      row.village_or_ward.toLowerCase().includes(query)
    );
  });
}
