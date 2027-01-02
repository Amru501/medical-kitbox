import { api } from "../api/client";
import { ApiError, runApi, throwIfApiFailed } from "../api/errors";
import type { components } from "../api/schema";

export type HouseholdSummary = components["schemas"]["HouseholdSummary"];
export type HouseholdDetail = components["schemas"]["HouseholdDetail"];
export type HouseholdCreate = components["schemas"]["HouseholdCreate"];
export type PersonRead = components["schemas"]["PersonRead"];
export type PersonCreate = components["schemas"]["PersonCreate"];
export type PersonPatch = components["schemas"]["PersonPatch"];
export type HealthProfileSnapshot = components["schemas"]["HealthProfileSnapshot"];
export type HealthProfileInput = components["schemas"]["HealthProfileInput"];
export type MedicineEntry = components["schemas"]["MedicineEntry"];
export type PersonVisitItem = components["schemas"]["PersonVisitItem"];

const PAGE_SIZE = 100;

export async function fetchAllHouseholds(): Promise<HouseholdSummary[]> {
  return runApi(async () => {
    const items: HouseholdSummary[] = [];
    let offset = 0;
    for (;;) {
      const { data, error, response } = await api.GET("/api/v1/households", {
        params: { query: { offset, limit: PAGE_SIZE } },
      });
      throwIfApiFailed(response, error);
      if (!data) {
        throw new ApiError(response.status, "");
      }
      items.push(...data.items);
      if (items.length >= data.total || data.items.length === 0) {
        return items;
      }
      offset += PAGE_SIZE;
    }
  });
}

export async function createHousehold(body: HouseholdCreate): Promise<HouseholdSummary> {
  return runApi(async () => {
    const payload: HouseholdCreate = {
      house_name: body.house_name,
      building_number: body.building_number,
      village_or_ward: body.village_or_ward,
    };
    const { data, error, response } = await api.POST("/api/v1/households", {
      body: payload,
      headers: { "Content-Type": "application/json" },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function getHousehold(householdId: string): Promise<HouseholdDetail> {
  return runApi(async () => {
    const { data, error, response } = await api.GET("/api/v1/households/{household_id}", {
      params: { path: { household_id: householdId } },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function createPerson(householdId: string, body: PersonCreate): Promise<PersonRead> {
  return runApi(async () => {
    const { data, error, response } = await api.POST("/api/v1/households/{household_id}/people", {
      params: { path: { household_id: householdId } },
      body,
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function updatePerson(personId: string, body: PersonPatch): Promise<PersonRead> {
  return runApi(async () => {
    const { data, error, response } = await api.PATCH("/api/v1/people/{person_id}", {
      params: { path: { person_id: personId } },
      body,
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function changePersonStatus(
  personId: string,
  status: "deceased" | "moved",
  statusDate: string,
): Promise<PersonRead> {
  return runApi(async () => {
    const { data, error, response } = await api.POST("/api/v1/people/{person_id}/status", {
      params: { path: { person_id: personId } },
      body: { status, status_date: statusDate },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function setHouseholdHead(householdId: string, personId: string): Promise<HouseholdSummary> {
  return runApi(async () => {
    const { data, error, response } = await api.POST("/api/v1/households/{household_id}/head", {
      params: { path: { household_id: householdId } },
      body: { person_id: personId },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function recordHouseholdConsent(
  householdId: string,
  consentGiven: boolean,
  adultVisibility: { person_id: string; visible_to_head: boolean }[],
): Promise<HouseholdSummary> {
  return runApi(async () => {
    const { data, error, response } = await api.POST("/api/v1/households/{household_id}/consent", {
      params: { path: { household_id: householdId } },
      body: { consent_given: consentGiven, adult_visibility: adultVisibility },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function requestEmailVerification(personId: string): Promise<void> {
  return runApi(async () => {
    const { error, response } = await api.POST("/api/v1/people/{person_id}/email/request-verification", {
      params: { path: { person_id: personId } },
    });
    throwIfApiFailed(response, error);
  });
}

export async function verifyPersonEmail(personId: string, code: string): Promise<void> {
  return runApi(async () => {
    const { error, response } = await api.POST("/api/v1/people/{person_id}/email/verify", {
      params: { path: { person_id: personId } },
      body: { code },
    });
    throwIfApiFailed(response, error);
  });
}

export async function getHealthProfile(personId: string): Promise<HealthProfileSnapshot | null> {
  return runApi(async () => {
    const { data, error, response } = await api.GET("/api/v1/people/{person_id}/health-profile", {
      params: { path: { person_id: personId } },
    });
    if (response.status === 404) {
      return null;
    }
    throwIfApiFailed(response, error);
    return data ?? null;
  });
}

export async function fetchPersonVisits(personId: string): Promise<PersonVisitItem[]> {
  return runApi(async () => {
    const { data, error, response } = await api.GET("/api/v1/people/{person_id}/visits", {
      params: { path: { person_id: personId } },
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export async function putHealthProfile(
  personId: string,
  body: HealthProfileInput,
): Promise<HealthProfileSnapshot> {
  return runApi(async () => {
    const { data, error, response } = await api.PUT("/api/v1/people/{person_id}/health-profile", {
      params: { path: { person_id: personId } },
      body,
    });
    throwIfApiFailed(response, error);
    if (!data) {
      throw new ApiError(response.status, "");
    }
    return data;
  });
}

export function profileWithMedicines(
  existing: HealthProfileSnapshot | null,
  medicines: MedicineEntry[],
): HealthProfileInput {
  return {
    conditions: existing?.conditions ?? [],
    medicines,
    allergies: existing?.allergies ?? [],
    past_surgeries_or_hospital_stays: existing?.past_surgeries_or_hospital_stays ?? [],
    family_history: existing?.family_history ?? [],
    tobacco_habits: existing?.tobacco_habits ?? null,
    alcohol_habits: existing?.alcohol_habits ?? null,
    disability: existing?.disability ?? null,
    notes_for_doctor: existing?.notes_for_doctor ?? null,
  };
}
