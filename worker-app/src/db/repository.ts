import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from "@capacitor-community/sqlite";
import { Capacitor } from "@capacitor/core";
import type { Failure, QueueEntry, QueueRepository, QueueState, SyncItem } from "../sync/queue";
import { getOrCreateDatabaseKey, type SecureKeyStore } from "./key";
import { runMigrations, type SqlExecutor, type SqlValue } from "./schema";

export const DATABASE_NAME = "kitbox_worker";
const INITIAL_SCHEMA_VERSION = 1;

export type PersonStatus = "active" | "deceased" | "moved";
export type ObservationType = "pulse" | "spo2" | "temperature" | "glucose" | "muac" | "blood_pressure";
export type GlucoseContext = "fasting" | "random" | "post_meal";
export type ObservationSource = "device" | "manual";

export type HouseholdRecord = {
  id: string;
  server_id: string | null;
  house_name: string;
  building_number: string;
  village_or_ward: string;
  primary_facility_id: string | null;
  consent_recorded_at: string | null;
  head_person_id: string | null;
  sync_state: QueueState;
  created_at: string;
  updated_at: string;
};

export type PersonRecord = {
  id: string;
  server_id: string | null;
  household_id: string;
  full_name: string;
  date_of_birth: string;
  sex: string;
  relationship_to_head: string;
  blood_group: string;
  phone: string | null;
  email: string | null;
  email_verified_at: string | null;
  is_pregnant: boolean | null;
  status: PersonStatus;
  status_date: string | null;
  visible_to_head: boolean;
  notes_for_doctor: string | null;
  sync_state: QueueState;
  created_at: string;
  updated_at: string;
};

export type VisitRecord = {
  id: string;
  server_id: string | null;
  household_id: string;
  worker_id: string | null;
  facility_id: string | null;
  visited_at: string;
  notes: string | null;
  sync_state: QueueState;
  created_at: string;
  updated_at: string;
};

export type EncounterRecord = {
  id: string;
  server_id: string | null;
  visit_id: string;
  person_id: string;
  symptoms_text: string | null;
  medicine_changes: string | null;
  referral_flag: boolean;
  follow_up_date: string | null;
  sync_state: QueueState;
  created_at: string;
  updated_at: string;
};

export type ObservationRecord = {
  id: string;
  server_id: string | null;
  encounter_id: string;
  type: ObservationType;
  value: number;
  value_secondary: number | null;
  unit: string;
  glucose_context: GlucoseContext | null;
  measured_at: string;
  source: ObservationSource;
  device_id: string | null;
  client_id: string;
  amends_id: string | null;
  sync_state: QueueState;
  created_at: string;
};

type RawPersonRow = Omit<PersonRecord, "is_pregnant" | "visible_to_head"> & {
  is_pregnant: number | null;
  visible_to_head: number;
};

type RawEncounterRow = Omit<EncounterRecord, "referral_flag"> & {
  referral_flag: number;
};

type RawQueueRow = {
  local_id: string;
  kind: SyncItem["kind"];
  operation: SyncItem["operation"];
  payload_json: string;
  state: QueueState;
  attempts: number;
  server_id: string | null;
  server_received_at: string | null;
  retry_at: number | null;
  failure: Failure | null;
  client_timestamp: string;
  created_at: string;
  updated_at: string;
};

function toBool(value: number): boolean {
  return value === 1;
}

function toNullableBool(value: number | null): boolean | null {
  return value === null ? null : value === 1;
}

function fromBool(value: boolean): number {
  return value ? 1 : 0;
}

function fromNullableBool(value: boolean | null): number | null {
  return value === null ? null : value ? 1 : 0;
}

function mapPerson(row: RawPersonRow): PersonRecord {
  return {
    ...row,
    is_pregnant: toNullableBool(row.is_pregnant),
    visible_to_head: toBool(row.visible_to_head),
  };
}

function mapEncounter(row: RawEncounterRow): EncounterRecord {
  return {
    ...row,
    referral_flag: toBool(row.referral_flag),
  };
}

function mapQueueEntry(row: RawQueueRow): QueueEntry {
  const item = JSON.parse(row.payload_json) as SyncItem;
  const entry: QueueEntry = {
    item,
    state: row.state,
    attempts: row.attempts,
  };
  if (row.server_id !== null) entry.serverId = row.server_id;
  if (row.server_received_at !== null) entry.receivedAt = row.server_received_at;
  if (row.retry_at !== null) entry.retryAt = row.retry_at;
  if (row.failure !== null) entry.failure = row.failure;
  return entry;
}

const ENTITY_SYNC_SQL: Record<SyncItem["kind"], string> = {
  household: `UPDATE households SET sync_state = ?, server_id = COALESCE(?, server_id), updated_at = ? WHERE id = ? OR (server_id IS NOT NULL AND server_id = ?)`,
  person: `UPDATE people SET sync_state = ?, server_id = COALESCE(?, server_id), updated_at = ? WHERE id = ? OR (server_id IS NOT NULL AND server_id = ?)`,
  visit: `UPDATE visits SET sync_state = ?, server_id = COALESCE(?, server_id), updated_at = ? WHERE id = ?`,
  encounter: `UPDATE encounters SET sync_state = ?, server_id = COALESCE(?, server_id), updated_at = ? WHERE id = ?`,
  // Only sync metadata changes here; clinical measurement fields remain immutable.
  observation: `UPDATE observations SET sync_state = ?, server_id = COALESCE(?, server_id) WHERE client_id = ?`,
};

export type VisitBundle = {
  newPeople?: PersonRecord[];
  statusChanges?: { id: string; status: Exclude<PersonStatus, "active">; statusDate: string; updatedAt: string }[];
  visit: VisitRecord;
  encounters: EncounterRecord[];
  observations: ObservationRecord[];
  queueEntries: QueueEntry[];
};

export interface LocalRepository extends QueueRepository {
  upsertHousehold(record: HouseholdRecord): Promise<void>;
  getHousehold(id: string): Promise<HouseholdRecord | null>;
  listHouseholds(): Promise<HouseholdRecord[]>;

  // People are never deleted (use updatePersonStatus with status 'deceased' or 'moved').
  upsertPerson(record: PersonRecord): Promise<void>;
  getPerson(id: string): Promise<PersonRecord | null>;
  listPeopleByHousehold(householdId: string): Promise<PersonRecord[]>;
  updatePersonStatus(id: string, status: Exclude<PersonStatus, "active">, statusDate: string, updatedAt: string): Promise<void>;

  upsertVisit(record: VisitRecord): Promise<void>;
  getVisit(id: string): Promise<VisitRecord | null>;
  listVisitsByHousehold(householdId: string): Promise<VisitRecord[]>;

  upsertEncounter(record: EncounterRecord): Promise<void>;
  getEncounter(id: string): Promise<EncounterRecord | null>;
  listEncountersByVisit(visitId: string): Promise<EncounterRecord[]>;

  // Observations are append-only; corrections insert a new record with amends_id.
  insertObservation(record: ObservationRecord): Promise<void>;
  getObservation(id: string): Promise<ObservationRecord | null>;
  listObservationsByEncounter(encounterId: string): Promise<ObservationRecord[]>;

  /** Atomically write a visit, its encounters, observations, optional new people, and queue entries. */
  saveVisitBundle(bundle: VisitBundle): Promise<void>;

  /** Purge synced visits older than cutoffIso; never touches unsynced visits or children. */
  purgeOldSyncedVisits?(cutoffIso: string): Promise<number>;

  /** Remove an unassigned household cache only when it and all children are Synced. */
  deleteSyncedHouseholdCache?(householdId: string): Promise<boolean>;

  // QueueRepository (sync_queue table)
  list(): Promise<QueueEntry[]>;
  put(entries: QueueEntry[]): Promise<void>;
  close?(): Promise<void>;
}

/**
 * Single repository module for all local database access.
 * Implements QueueRepository so the existing sync queue runs directly on it.
 */
export function createRepository(
  db: SqlExecutor,
  clock: () => string = () => new Date().toISOString(),
  onClose?: () => Promise<void>,
): LocalRepository {
  async function withTransaction<T>(work: () => Promise<T>): Promise<T> {
    await db.beginTransaction();
    try {
      const result = await work();
      await db.commitTransaction();
      return result;
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  return {
    async upsertHousehold(record) {
      await db.run(
        `INSERT INTO households (
          id, server_id, house_name, building_number, village_or_ward,
          primary_facility_id, consent_recorded_at, head_person_id,
          sync_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(excluded.server_id, households.server_id),
          house_name = excluded.house_name,
          building_number = excluded.building_number,
          village_or_ward = excluded.village_or_ward,
          primary_facility_id = excluded.primary_facility_id,
          consent_recorded_at = excluded.consent_recorded_at,
          head_person_id = excluded.head_person_id,
          sync_state = excluded.sync_state,
          updated_at = excluded.updated_at`,
        [
          record.id,
          record.server_id,
          record.house_name,
          record.building_number,
          record.village_or_ward,
          record.primary_facility_id,
          record.consent_recorded_at,
          record.head_person_id,
          record.sync_state,
          record.created_at,
          record.updated_at,
        ],
      );
    },

    async getHousehold(id) {
      const rows = await db.query<HouseholdRecord>(
        `SELECT * FROM households WHERE id = ?`,
        [id],
      );
      return rows[0] ?? null;
    },

    async listHouseholds() {
      return db.query<HouseholdRecord>(
        `SELECT * FROM households ORDER BY created_at ASC, id ASC`,
      );
    },

    async upsertPerson(record) {
      await db.run(
        `INSERT INTO people (
          id, server_id, household_id, full_name, date_of_birth, sex,
          relationship_to_head, blood_group, phone, email, email_verified_at,
          is_pregnant, status, status_date, visible_to_head, notes_for_doctor,
          sync_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(excluded.server_id, people.server_id),
          household_id = excluded.household_id,
          full_name = excluded.full_name,
          date_of_birth = excluded.date_of_birth,
          sex = excluded.sex,
          relationship_to_head = excluded.relationship_to_head,
          blood_group = excluded.blood_group,
          phone = excluded.phone,
          email = excluded.email,
          email_verified_at = excluded.email_verified_at,
          is_pregnant = excluded.is_pregnant,
          status = excluded.status,
          status_date = excluded.status_date,
          visible_to_head = excluded.visible_to_head,
          notes_for_doctor = excluded.notes_for_doctor,
          sync_state = excluded.sync_state,
          updated_at = excluded.updated_at`,
        [
          record.id,
          record.server_id,
          record.household_id,
          record.full_name,
          record.date_of_birth,
          record.sex,
          record.relationship_to_head,
          record.blood_group,
          record.phone,
          record.email,
          record.email_verified_at,
          fromNullableBool(record.is_pregnant),
          record.status,
          record.status_date,
          fromBool(record.visible_to_head),
          record.notes_for_doctor,
          record.sync_state,
          record.created_at,
          record.updated_at,
        ],
      );
    },

    async getPerson(id) {
      const rows = await db.query<RawPersonRow>(
        `SELECT * FROM people WHERE id = ?`,
        [id],
      );
      return rows[0] ? mapPerson(rows[0]) : null;
    },

    async listPeopleByHousehold(householdId) {
      const rows = await db.query<RawPersonRow>(
        `SELECT * FROM people WHERE household_id = ? ORDER BY created_at ASC, id ASC`,
        [householdId],
      );
      return rows.map(mapPerson);
    },

    async updatePersonStatus(id, status, statusDate, updatedAt) {
      await db.run(
        `UPDATE people SET status = ?, status_date = ?, updated_at = ? WHERE id = ?`,
        [status, statusDate, updatedAt, id],
      );
    },

    async upsertVisit(record) {
      await db.run(
        `INSERT INTO visits (
          id, server_id, household_id, worker_id, facility_id,
          visited_at, notes, sync_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(excluded.server_id, visits.server_id),
          household_id = excluded.household_id,
          worker_id = excluded.worker_id,
          facility_id = excluded.facility_id,
          visited_at = excluded.visited_at,
          notes = excluded.notes,
          sync_state = excluded.sync_state,
          updated_at = excluded.updated_at`,
        [
          record.id,
          record.server_id,
          record.household_id,
          record.worker_id,
          record.facility_id,
          record.visited_at,
          record.notes,
          record.sync_state,
          record.created_at,
          record.updated_at,
        ],
      );
    },

    async getVisit(id) {
      const rows = await db.query<VisitRecord>(
        `SELECT * FROM visits WHERE id = ?`,
        [id],
      );
      return rows[0] ?? null;
    },

    async listVisitsByHousehold(householdId) {
      return db.query<VisitRecord>(
        `SELECT * FROM visits WHERE household_id = ? ORDER BY visited_at DESC, id ASC`,
        [householdId],
      );
    },

    async upsertEncounter(record) {
      await db.run(
        `INSERT INTO encounters (
          id, server_id, visit_id, person_id, symptoms_text,
          medicine_changes, referral_flag, follow_up_date,
          sync_state, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          server_id = COALESCE(excluded.server_id, encounters.server_id),
          visit_id = excluded.visit_id,
          person_id = excluded.person_id,
          symptoms_text = excluded.symptoms_text,
          medicine_changes = excluded.medicine_changes,
          referral_flag = excluded.referral_flag,
          follow_up_date = excluded.follow_up_date,
          sync_state = excluded.sync_state,
          updated_at = excluded.updated_at`,
        [
          record.id,
          record.server_id,
          record.visit_id,
          record.person_id,
          record.symptoms_text,
          record.medicine_changes,
          fromBool(record.referral_flag),
          record.follow_up_date,
          record.sync_state,
          record.created_at,
          record.updated_at,
        ],
      );
    },

    async getEncounter(id) {
      const rows = await db.query<RawEncounterRow>(
        `SELECT * FROM encounters WHERE id = ?`,
        [id],
      );
      return rows[0] ? mapEncounter(rows[0]) : null;
    },

    async listEncountersByVisit(visitId) {
      const rows = await db.query<RawEncounterRow>(
        `SELECT * FROM encounters WHERE visit_id = ? ORDER BY created_at ASC, id ASC`,
        [visitId],
      );
      return rows.map(mapEncounter);
    },

    async insertObservation(record) {
      await db.run(
        `INSERT INTO observations (
          id, server_id, encounter_id, type, value, value_secondary,
          unit, glucose_context, measured_at, source, device_id,
          client_id, amends_id, sync_state, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.server_id,
          record.encounter_id,
          record.type,
          record.value,
          record.value_secondary,
          record.unit,
          record.glucose_context,
          record.measured_at,
          record.source,
          record.device_id,
          record.client_id,
          record.amends_id,
          record.sync_state,
          record.created_at,
        ],
      );
    },

    async getObservation(id) {
      const rows = await db.query<ObservationRecord>(
        `SELECT * FROM observations WHERE id = ?`,
        [id],
      );
      return rows[0] ?? null;
    },

    async listObservationsByEncounter(encounterId) {
      return db.query<ObservationRecord>(
        `SELECT * FROM observations WHERE encounter_id = ? ORDER BY measured_at ASC, id ASC`,
        [encounterId],
      );
    },

    async saveVisitBundle(bundle) {
      const now = clock();
      await withTransaction(async () => {
        for (const person of bundle.newPeople ?? []) {
          await db.run(
            `INSERT INTO people (
              id, server_id, household_id, full_name, date_of_birth, sex,
              relationship_to_head, blood_group, phone, email, email_verified_at,
              is_pregnant, status, status_date, visible_to_head, notes_for_doctor,
              sync_state, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              person.id,
              person.server_id,
              person.household_id,
              person.full_name,
              person.date_of_birth,
              person.sex,
              person.relationship_to_head,
              person.blood_group,
              person.phone,
              person.email,
              person.email_verified_at,
              fromNullableBool(person.is_pregnant),
              person.status,
              person.status_date,
              fromBool(person.visible_to_head),
              person.notes_for_doctor,
              person.sync_state,
              person.created_at,
              person.updated_at,
            ],
            true,
          );
        }

        for (const change of bundle.statusChanges ?? []) {
          await db.run(
            `UPDATE people SET status = ?, status_date = ?, updated_at = ? WHERE id = ?`,
            [change.status, change.statusDate, change.updatedAt, change.id],
            true,
          );
        }

        const visit = bundle.visit;
        await db.run(
          `INSERT INTO visits (
            id, server_id, household_id, worker_id, facility_id,
            visited_at, notes, sync_state, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            visit.id,
            visit.server_id,
            visit.household_id,
            visit.worker_id,
            visit.facility_id,
            visit.visited_at,
            visit.notes,
            visit.sync_state,
            visit.created_at,
            visit.updated_at,
          ],
          true,
        );

        for (const encounter of bundle.encounters) {
          await db.run(
            `INSERT INTO encounters (
              id, server_id, visit_id, person_id, symptoms_text,
              medicine_changes, referral_flag, follow_up_date,
              sync_state, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              encounter.id,
              encounter.server_id,
              encounter.visit_id,
              encounter.person_id,
              encounter.symptoms_text,
              encounter.medicine_changes,
              fromBool(encounter.referral_flag),
              encounter.follow_up_date,
              encounter.sync_state,
              encounter.created_at,
              encounter.updated_at,
            ],
            true,
          );
        }

        for (const obs of bundle.observations) {
          await db.run(
            `INSERT INTO observations (
              id, server_id, encounter_id, type, value, value_secondary,
              unit, glucose_context, measured_at, source, device_id,
              client_id, amends_id, sync_state, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              obs.id,
              obs.server_id,
              obs.encounter_id,
              obs.type,
              obs.value,
              obs.value_secondary,
              obs.unit,
              obs.glucose_context,
              obs.measured_at,
              obs.source,
              obs.device_id,
              obs.client_id,
              obs.amends_id,
              obs.sync_state,
              obs.created_at,
            ],
            true,
          );
        }

        for (const entry of bundle.queueEntries) {
          const item = entry.item;
          const serverId: SqlValue = entry.serverId ?? null;
          const receivedAt: SqlValue = entry.receivedAt ?? null;
          const retryAt: SqlValue = entry.retryAt ?? null;
          const failure: SqlValue = entry.failure ?? null;
          await db.run(
            `INSERT INTO sync_queue (
              local_id, kind, operation, payload_json, state, attempts,
              server_id, server_received_at, retry_at, failure,
              client_timestamp, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              item.client_id,
              item.kind,
              item.operation,
              JSON.stringify(item),
              entry.state,
              entry.attempts,
              serverId,
              receivedAt,
              retryAt,
              failure,
              item.client_timestamp,
              now,
              now,
            ],
            true,
          );
        }
      });
    },

    async purgeOldSyncedVisits(cutoffIso) {
      let purged = 0;
      await withTransaction(async () => {
        const candidates = await db.query<{ id: string }>(
          `SELECT v.id
           FROM visits v
           WHERE v.sync_state = 'Synced'
             AND v.visited_at < ?
             AND NOT EXISTS (
               SELECT 1 FROM encounters e
               WHERE e.visit_id = v.id AND e.sync_state <> 'Synced'
             )
             AND NOT EXISTS (
               SELECT 1 FROM observations o
               JOIN encounters e ON e.id = o.encounter_id
               WHERE e.visit_id = v.id AND o.sync_state <> 'Synced'
             )`,
          [cutoffIso],
        );
        for (const row of candidates) {
          const encs = await db.query<{ id: string }>(
            `SELECT id FROM encounters WHERE visit_id = ?`,
            [row.id],
          );
          for (const enc of encs) {
            await db.run(
              `DELETE FROM observations WHERE encounter_id = ? AND amends_id IS NOT NULL`,
              [enc.id],
              true,
            );
            await db.run(
              `DELETE FROM observations WHERE encounter_id = ?`,
              [enc.id],
              true,
            );
            await db.run(
              `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
              [enc.id],
              true,
            );
          }
          await db.run(`DELETE FROM encounters WHERE visit_id = ?`, [row.id], true);
          await db.run(`DELETE FROM visits WHERE id = ?`, [row.id], true);
          await db.run(
            `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
            [row.id],
            true,
          );
          purged += 1;
        }
      });
      return purged;
    },

    async deleteSyncedHouseholdCache(householdId) {
      let removed = false;
      await withTransaction(async () => {
        const hhRows = await db.query<{ id: string; server_id: string | null; sync_state: QueueState }>(
          `SELECT id, server_id, sync_state FROM households WHERE id = ?`,
          [householdId],
        );
        const hh = hhRows[0];
        if (!hh || hh.sync_state !== "Synced" || !hh.server_id) return;

        const unsyncedPeople = await db.query<{ id: string }>(
          `SELECT id FROM people WHERE household_id = ? AND sync_state <> 'Synced' LIMIT 1`,
          [householdId],
        );
        if (unsyncedPeople.length > 0) return;

        const unsyncedVisits = await db.query<{ id: string }>(
          `SELECT id FROM visits WHERE household_id = ? AND sync_state <> 'Synced' LIMIT 1`,
          [householdId],
        );
        if (unsyncedVisits.length > 0) return;

        const unsyncedEnc = await db.query<{ id: string }>(
          `SELECT e.id FROM encounters e JOIN visits v ON v.id = e.visit_id
           WHERE v.household_id = ? AND e.sync_state <> 'Synced' LIMIT 1`,
          [householdId],
        );
        if (unsyncedEnc.length > 0) return;

        const unsyncedObs = await db.query<{ id: string }>(
          `SELECT o.id FROM observations o
           JOIN encounters e ON e.id = o.encounter_id
           JOIN visits v ON v.id = e.visit_id
           WHERE v.household_id = ? AND o.sync_state <> 'Synced' LIMIT 1`,
          [householdId],
        );
        if (unsyncedObs.length > 0) return;

        const visitRows = await db.query<{ id: string }>(
          `SELECT id FROM visits WHERE household_id = ?`,
          [householdId],
        );
        for (const v of visitRows) {
          const encRows = await db.query<{ id: string }>(
            `SELECT id FROM encounters WHERE visit_id = ?`,
            [v.id],
          );
          for (const enc of encRows) {
            await db.run(
              `DELETE FROM observations WHERE encounter_id = ? AND amends_id IS NOT NULL`,
              [enc.id],
              true,
            );
            await db.run(`DELETE FROM observations WHERE encounter_id = ?`, [enc.id], true);
            await db.run(
              `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
              [enc.id],
              true,
            );
          }
          await db.run(`DELETE FROM encounters WHERE visit_id = ?`, [v.id], true);
          await db.run(
            `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
            [v.id],
            true,
          );
        }
        await db.run(`DELETE FROM visits WHERE household_id = ?`, [householdId], true);

        const peopleRows = await db.query<{ id: string }>(
          `SELECT id FROM people WHERE household_id = ?`,
          [householdId],
        );
        for (const p of peopleRows) {
          await db.run(
            `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
            [p.id],
            true,
          );
        }
        await db.run(`DELETE FROM people WHERE household_id = ?`, [householdId], true);
        await db.run(`DELETE FROM households WHERE id = ?`, [householdId], true);
        await db.run(
          `DELETE FROM sync_queue WHERE local_id = ? AND state = 'Synced'`,
          [householdId],
          true,
        );
        removed = true;
      });
      return removed;
    },

    async list() {
      const rows = await db.query<RawQueueRow>(
        `SELECT local_id, kind, operation, payload_json, state, attempts,
                server_id, server_received_at, retry_at, failure,
                client_timestamp, created_at, updated_at
         FROM sync_queue
         ORDER BY client_timestamp ASC, created_at ASC, local_id ASC`,
      );
      return rows.map(mapQueueEntry);
    },

    async put(entries) {
      if (!entries.length) return;
      const now = clock();
      await withTransaction(async () => {
        for (const entry of entries) {
          const item = entry.item;
          const serverId: SqlValue = entry.serverId ?? null;
          const receivedAt: SqlValue = entry.receivedAt ?? null;
          const retryAt: SqlValue = entry.retryAt ?? null;
          const failure: SqlValue = entry.failure ?? null;

          await db.run(
            `INSERT INTO sync_queue (
              local_id, kind, operation, payload_json, state, attempts,
              server_id, server_received_at, retry_at, failure,
              client_timestamp, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(local_id) DO UPDATE SET
              kind = excluded.kind,
              operation = excluded.operation,
              payload_json = excluded.payload_json,
              state = excluded.state,
              attempts = excluded.attempts,
              server_id = COALESCE(excluded.server_id, sync_queue.server_id),
              server_received_at = COALESCE(excluded.server_received_at, sync_queue.server_received_at),
              retry_at = excluded.retry_at,
              failure = excluded.failure,
              client_timestamp = excluded.client_timestamp,
              updated_at = excluded.updated_at`,
            [
              item.client_id,
              item.kind,
              item.operation,
              JSON.stringify(item),
              entry.state,
              entry.attempts,
              serverId,
              receivedAt,
              retryAt,
              failure,
              item.client_timestamp,
              now,
              now,
            ],
            true,
          );

          const syncParams: SqlValue[] = item.kind === "observation"
            ? [entry.state, serverId, item.client_id]
            : item.kind === "household" || item.kind === "person"
              ? [entry.state, serverId, now, item.client_id, item.target_id ?? null]
              : [entry.state, serverId, now, item.client_id];
          await db.run(ENTITY_SYNC_SQL[item.kind], syncParams, true);
        }
      });
    },

    close: onClose,
  };
}

function wrapCapacitorConnection(connection: SQLiteDBConnection): SqlExecutor {
  return {
    async execute(sql, inTransaction = false) {
      await connection.execute(sql, !inTransaction);
    },
    async run(sql, params = [], inTransaction = false) {
      await connection.run(sql, params, !inTransaction);
    },
    async query<T extends Record<string, unknown>>(sql: string, params: SqlValue[] = []) {
      const result = await connection.query(sql, params);
      return (result.values ?? []) as T[];
    },
    async beginTransaction() {
      await connection.beginTransaction();
    },
    async commitTransaction() {
      await connection.commitTransaction();
    },
    async rollbackTransaction() {
      await connection.rollbackTransaction();
    },
  };
}

let openRepositoryPromise: Promise<LocalRepository> | undefined;

/**
 * Open the SQLCipher-encrypted local database on Android using the key stored
 * only in the Android Keystore via @aparajita/capacitor-secure-storage.
 */
export async function openEncryptedRepository(keyStore?: SecureKeyStore): Promise<LocalRepository> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error("db_native_required");
  }
  const key = await getOrCreateDatabaseKey(keyStore);
  const sqlite = new SQLiteConnection(CapacitorSQLite);

  const stored = await sqlite.isSecretStored();
  if (stored.result) {
    const check = await sqlite.checkEncryptionSecret(key);
    if (!check.result) {
      throw new Error("db_key_mismatch");
    }
  } else {
    await sqlite.setEncryptionSecret(key);
  }

  const existing = await sqlite.isConnection(DATABASE_NAME, false);
  const connection = existing.result
    ? await sqlite.retrieveConnection(DATABASE_NAME, false)
    : await sqlite.createConnection(DATABASE_NAME, true, "secret", INITIAL_SCHEMA_VERSION, false);
  await connection.open();

  const executor = wrapCapacitorConnection(connection);
  // Note: @capacitor-community/sqlite's clearEncryptionSecret() calls closeAllConnections(),
  // so it must not run while the connection is open. Clear the plugin copy in onClose() instead.
  await executor.execute("PRAGMA foreign_keys = ON", true);
  await runMigrations(executor);

  return createRepository(executor, undefined, async () => {
    openRepositoryPromise = undefined;
    try {
      await sqlite.closeConnection(DATABASE_NAME, false);
    } finally {
      await sqlite.clearEncryptionSecret().catch(() => undefined);
    }
  });
}

export function getEncryptedRepository(): Promise<LocalRepository> {
  if (!openRepositoryPromise) {
    openRepositoryPromise = openEncryptedRepository().catch((error) => {
      openRepositoryPromise = undefined;
      throw error;
    });
  }
  return openRepositoryPromise;
}

/**
 * Close the cached encrypted repository connection (if open) and clear the
 * singleton handle before wiping the database file.
 */
export async function resetEncryptedRepositoryConnection(): Promise<void> {
  const pending = openRepositoryPromise;
  openRepositoryPromise = undefined;
  if (!pending) return;
  try {
    const repo = await pending;
    await repo.close?.();
  } catch {
    // Ignore close errors if the open itself failed or the connection is gone.
  }
}
