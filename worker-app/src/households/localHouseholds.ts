import type {
  HouseholdRecord,
  LocalRepository,
  PersonRecord,
} from "../db/repository";
import type { QueueEntry, QueueState, SyncItem } from "../sync/queue";
import type {
  HouseholdCreate,
  HouseholdDetail,
  HouseholdSummary,
  PersonCreate,
  PersonRead,
} from "./householdApi";

export type LocalHouseholdSummary = HouseholdSummary & {
  sync_state: QueueState;
  server_id: string | null;
};

export type LocalPersonRead = PersonRead & {
  sync_state: QueueState;
  server_id: string | null;
};

export type LocalHouseholdDetail = Omit<HouseholdDetail, "people"> & {
  sync_state: QueueState;
  server_id: string | null;
  people: LocalPersonRead[];
};

export function toHouseholdSummary(record: HouseholdRecord): LocalHouseholdSummary {
  return {
    id: record.id,
    server_id: record.server_id,
    house_name: record.house_name,
    building_number: record.building_number,
    village_or_ward: record.village_or_ward,
    primary_facility_id: record.primary_facility_id ?? "",
    consent_recorded_at: record.consent_recorded_at,
    head_person_id: record.head_person_id,
    sync_state: record.sync_state,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

export function toPersonRead(record: PersonRecord): LocalPersonRead {
  return {
    id: record.id,
    server_id: record.server_id,
    household_id: record.household_id,
    full_name: record.full_name,
    date_of_birth: record.date_of_birth,
    sex: record.sex,
    relationship_to_head: record.relationship_to_head,
    blood_group: record.blood_group,
    phone: record.phone,
    email: record.email,
    email_verified_at: record.email_verified_at,
    is_pregnant: record.is_pregnant,
    status: record.status,
    status_date: record.status_date,
    visible_to_head: record.visible_to_head,
    notes_for_doctor: record.notes_for_doctor,
    sync_state: record.sync_state,
    created_at: record.created_at,
    updated_at: record.updated_at,
  };
}

export async function listLocalHouseholds(repo: LocalRepository): Promise<LocalHouseholdSummary[]> {
  const rows = await repo.listHouseholds();
  return rows.map(toHouseholdSummary);
}

export async function getLocalHouseholdDetail(
  repo: LocalRepository,
  householdId: string,
): Promise<LocalHouseholdDetail | null> {
  const household = await repo.getHousehold(householdId);
  if (!household) return null;
  const people = await repo.listPeopleByHousehold(household.id);
  return {
    ...toHouseholdSummary(household),
    people: people.map(toPersonRead),
  };
}

function triggerSync(syncNow: (() => Promise<void>) | undefined): void {
  if (!syncNow) return;
  void syncNow().catch(() => undefined);
}

/**
 * Save a new household locally first with a client UUID and state Queued,
 * enqueue it in sync_queue, and trigger background sync without blocking the UI.
 */
export async function createHouseholdLocal(
  repo: LocalRepository,
  values: HouseholdCreate,
  options: {
    syncNow?: () => Promise<void>;
    makeId?: () => string;
    now?: () => string;
  } = {},
): Promise<HouseholdRecord> {
  const id = (options.makeId ?? (() => crypto.randomUUID()))();
  const timestamp = (options.now ?? (() => new Date().toISOString()))();

  const record: HouseholdRecord = {
    id,
    server_id: null,
    house_name: values.house_name.trim(),
    building_number: values.building_number.trim(),
    village_or_ward: values.village_or_ward.trim(),
    primary_facility_id: null,
    consent_recorded_at: null,
    head_person_id: null,
    sync_state: "Queued",
    created_at: timestamp,
    updated_at: timestamp,
  };

  const item: SyncItem = {
    client_id: id,
    client_timestamp: timestamp,
    operation: "create",
    kind: "household",
    data: {
      house_name: record.house_name,
      building_number: record.building_number,
      village_or_ward: record.village_or_ward,
    },
  };

  const entry: QueueEntry = { item, state: "Queued", attempts: 0 };
  await repo.upsertHousehold(record);
  await repo.put([entry]);
  triggerSync(options.syncNow);
  return record;
}

/**
 * Edit an existing household locally first and queue the change.
 * If the record already has a server_id, queues an update referencing target_id and base_updated_at.
 * Otherwise keeps the pending create client_id with updated data.
 */
export async function updateHouseholdLocal(
  repo: LocalRepository,
  householdId: string,
  values: HouseholdCreate,
  options: {
    syncNow?: () => Promise<void>;
    makeId?: () => string;
    now?: () => string;
  } = {},
): Promise<HouseholdRecord> {
  const existing = await repo.getHousehold(householdId);
  if (!existing) throw new Error("household_not_found");

  const timestamp = (options.now ?? (() => new Date().toISOString()))();
  const updated: HouseholdRecord = {
    ...existing,
    house_name: values.house_name.trim(),
    building_number: values.building_number.trim(),
    village_or_ward: values.village_or_ward.trim(),
    sync_state: "Queued",
    updated_at: timestamp,
  };

  const data = {
    house_name: updated.house_name,
    building_number: updated.building_number,
    village_or_ward: updated.village_or_ward,
  };

  const entry: QueueEntry = existing.server_id
    ? {
        item: {
          client_id: (options.makeId ?? (() => crypto.randomUUID()))(),
          client_timestamp: timestamp,
          operation: "update",
          target_id: existing.server_id,
          base_updated_at: existing.updated_at,
          kind: "household",
          data,
        },
        state: "Queued",
        attempts: 0,
      }
    : {
        item: {
          client_id: existing.id,
          client_timestamp: existing.created_at,
          operation: "create",
          kind: "household",
          data,
        },
        state: "Queued",
        attempts: 0,
      };

  await repo.upsertHousehold(updated);
  await repo.put([entry]);
  triggerSync(options.syncNow);
  return updated;
}

/**
 * Save a new household member locally first with a client UUID and state Queued,
 * enqueue it referencing household_client_id, and trigger background sync.
 */
export async function createPersonLocal(
  repo: LocalRepository,
  householdId: string,
  values: PersonCreate,
  options: {
    syncNow?: () => Promise<void>;
    makeId?: () => string;
    now?: () => string;
  } = {},
): Promise<PersonRecord> {
  const id = (options.makeId ?? (() => crypto.randomUUID()))();
  const timestamp = (options.now ?? (() => new Date().toISOString()))();

  const record: PersonRecord = {
    id,
    server_id: null,
    household_id: householdId,
    full_name: values.full_name.trim(),
    date_of_birth: values.date_of_birth,
    sex: values.sex,
    relationship_to_head: values.relationship_to_head.trim(),
    blood_group: values.blood_group,
    phone: values.phone ?? null,
    email: values.email ?? null,
    email_verified_at: null,
    is_pregnant: values.is_pregnant ?? null,
    status: "active",
    status_date: null,
    visible_to_head: true,
    notes_for_doctor: values.notes_for_doctor ?? null,
    sync_state: "Queued",
    created_at: timestamp,
    updated_at: timestamp,
  };

  const item: SyncItem = {
    client_id: id,
    client_timestamp: timestamp,
    operation: "create",
    kind: "person",
    household_client_id: householdId,
    data: {
      full_name: record.full_name,
      date_of_birth: record.date_of_birth,
      sex: record.sex,
      relationship_to_head: record.relationship_to_head,
      blood_group: record.blood_group,
      phone: record.phone,
      email: record.email,
      is_pregnant: record.is_pregnant,
      notes_for_doctor: record.notes_for_doctor,
    },
  };

  await repo.upsertPerson(record);
  await repo.put([{ item, state: "Queued", attempts: 0 }]);
  triggerSync(options.syncNow);
  return record;
}

/**
 * Edit an existing member locally first and queue the change.
 * Preserves the original client_id when still unsynced; uses target_id + base_updated_at once synced.
 */
export async function updatePersonLocal(
  repo: LocalRepository,
  personId: string,
  values: PersonCreate,
  options: {
    syncNow?: () => Promise<void>;
    makeId?: () => string;
    now?: () => string;
  } = {},
): Promise<PersonRecord> {
  const existing = await repo.getPerson(personId);
  if (!existing) throw new Error("person_not_found");

  const timestamp = (options.now ?? (() => new Date().toISOString()))();
  const updated: PersonRecord = {
    ...existing,
    full_name: values.full_name.trim(),
    date_of_birth: values.date_of_birth,
    sex: values.sex,
    relationship_to_head: values.relationship_to_head.trim(),
    blood_group: values.blood_group,
    phone: values.phone ?? existing.phone,
    email: values.email ?? existing.email,
    is_pregnant: values.is_pregnant ?? existing.is_pregnant,
    notes_for_doctor: values.notes_for_doctor ?? null,
    sync_state: "Queued",
    updated_at: timestamp,
  };

  const data = {
    full_name: updated.full_name,
    date_of_birth: updated.date_of_birth,
    sex: updated.sex,
    relationship_to_head: updated.relationship_to_head,
    blood_group: updated.blood_group,
    phone: updated.phone,
    email: updated.email,
    is_pregnant: updated.is_pregnant,
    notes_for_doctor: updated.notes_for_doctor,
  };

  const entry: QueueEntry = existing.server_id
    ? {
        item: {
          client_id: (options.makeId ?? (() => crypto.randomUUID()))(),
          client_timestamp: timestamp,
          operation: "update",
          target_id: existing.server_id,
          base_updated_at: existing.updated_at,
          kind: "person",
          household_client_id: existing.household_id,
          data,
        },
        state: "Queued",
        attempts: 0,
      }
    : {
        item: {
          client_id: existing.id,
          client_timestamp: existing.created_at,
          operation: "create",
          kind: "person",
          household_client_id: existing.household_id,
          data,
        },
        state: "Queued",
        attempts: 0,
      };

  await repo.upsertPerson(updated);
  await repo.put([entry]);
  triggerSync(options.syncNow);
  return updated;
}

/**
 * Cache server households into the local DB without overwriting unsynced local changes.
 * Maps server IDs onto existing local records matched by server_id or id.
 */
export async function cacheServerHouseholds(
  repo: LocalRepository,
  serverHouseholds: HouseholdSummary[],
): Promise<void> {
  const existingRows = await repo.listHouseholds();
  const existingQueue = await repo.list();
  const knownQueueIds = new Set(existingQueue.map((e) => e.item.client_id));
  const anchorEntries: QueueEntry[] = [];
  const byServerId = new Map<string, HouseholdRecord>();
  const byId = new Map<string, HouseholdRecord>();
  for (const row of existingRows) {
    byId.set(row.id, row);
    if (row.server_id) byServerId.set(row.server_id, row);
  }

  for (const remote of serverHouseholds) {
    const match = byServerId.get(remote.id) ?? byId.get(remote.id);
    if (match && match.sync_state !== "Synced") {
      continue;
    }
    const localId = match?.id ?? remote.id;
    await repo.upsertHousehold({
      id: localId,
      server_id: remote.id,
      house_name: remote.house_name,
      building_number: remote.building_number,
      village_or_ward: remote.village_or_ward,
      primary_facility_id: remote.primary_facility_id,
      consent_recorded_at: remote.consent_recorded_at ?? null,
      head_person_id: remote.head_person_id ?? null,
      sync_state: "Synced",
      created_at: match?.created_at ?? remote.created_at,
      updated_at: remote.updated_at,
    });
    if (!knownQueueIds.has(localId)) {
      anchorEntries.push({
        item: {
          client_id: localId,
          client_timestamp: match?.created_at ?? remote.created_at,
          operation: "create",
          kind: "household",
          data: {
            house_name: remote.house_name,
            building_number: remote.building_number,
            village_or_ward: remote.village_or_ward,
          },
        },
        state: "Synced",
        attempts: 1,
        serverId: remote.id,
        receivedAt: remote.updated_at,
      });
      knownQueueIds.add(localId);
    }
  }
  if (anchorEntries.length > 0) {
    await repo.put(anchorEntries);
  }
}

/**
 * Cache a server household detail (and its people) locally without overwriting unsynced edits.
 */
export async function cacheServerHouseholdDetail(
  repo: LocalRepository,
  remote: HouseholdDetail,
): Promise<void> {
  await cacheServerHouseholds(repo, [remote]);
  const localHousehold = (await repo.listHouseholds()).find(
    (h) => h.server_id === remote.id || h.id === remote.id,
  );
  if (!localHousehold) return;

  const existingPeople = await repo.listPeopleByHousehold(localHousehold.id);
  const existingQueue = await repo.list();
  const knownQueueIds = new Set(existingQueue.map((e) => e.item.client_id));
  const anchorEntries: QueueEntry[] = [];
  const byServerId = new Map<string, PersonRecord>();
  const byId = new Map<string, PersonRecord>();
  for (const row of existingPeople) {
    byId.set(row.id, row);
    if (row.server_id) byServerId.set(row.server_id, row);
  }

  for (const person of remote.people) {
    const match = byServerId.get(person.id) ?? byId.get(person.id);
    if (match && match.sync_state !== "Synced") {
      continue;
    }
    const localId = match?.id ?? person.id;
    await repo.upsertPerson({
      id: localId,
      server_id: person.id,
      household_id: localHousehold.id,
      full_name: person.full_name,
      date_of_birth: person.date_of_birth,
      sex: person.sex,
      relationship_to_head: person.relationship_to_head,
      blood_group: person.blood_group,
      phone: person.phone ?? null,
      email: person.email ?? null,
      email_verified_at: person.email_verified_at ?? null,
      is_pregnant: person.is_pregnant ?? null,
      status: person.status,
      status_date: person.status_date ?? null,
      visible_to_head: person.visible_to_head,
      notes_for_doctor: person.notes_for_doctor ?? null,
      sync_state: "Synced",
      created_at: match?.created_at ?? person.created_at,
      updated_at: person.updated_at,
    });
    if (!knownQueueIds.has(localId)) {
      anchorEntries.push({
        item: {
          client_id: localId,
          client_timestamp: match?.created_at ?? person.created_at,
          operation: "create",
          kind: "person",
          household_client_id: localHousehold.id,
          data: {
            full_name: person.full_name,
            date_of_birth: person.date_of_birth,
            sex: person.sex,
            relationship_to_head: person.relationship_to_head,
            blood_group: person.blood_group,
            phone: person.phone ?? null,
            email: person.email ?? null,
            is_pregnant: person.is_pregnant ?? null,
            notes_for_doctor: person.notes_for_doctor ?? null,
          },
        },
        state: "Synced",
        attempts: 1,
        serverId: person.id,
        receivedAt: person.updated_at,
      });
      knownQueueIds.add(localId);
    }
  }
  if (anchorEntries.length > 0) {
    await repo.put(anchorEntries);
  }
}
