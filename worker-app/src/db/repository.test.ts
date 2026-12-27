// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import {
  createSyncRunner,
  recoverInterrupted,
  type QueueEntry,
  type SyncItem,
} from "../sync/queue";
import {
  createRepository,
  type EncounterRecord,
  type HouseholdRecord,
  type ObservationRecord,
  type PersonRecord,
  type VisitRecord,
} from "./repository";
import {
  getSchemaVersion,
  MIGRATIONS,
  runMigrations,
  SCHEMA_VERSION,
  type SqlExecutor,
  type SqlValue,
} from "./schema";

type NativeStatement = {
  run: (...params: SqlValue[]) => unknown;
  all: (...params: SqlValue[]) => Record<string, unknown>[];
};

type NativeDatabase = {
  exec: (sql: string) => void;
  prepare: (sql: string) => NativeStatement;
  close: () => void;
};

type NodeSqliteModule = {
  DatabaseSync: new (path: string) => NativeDatabase;
};

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as NodeSqliteModule;

function openTestExecutor(nativeDb?: NativeDatabase): { nativeDb: NativeDatabase; executor: SqlExecutor } {
  const db = nativeDb ?? new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const executor: SqlExecutor = {
    async execute(sql) {
      db.exec(sql);
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
    async query<T extends Record<string, unknown>>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async beginTransaction() {
      db.exec("BEGIN IMMEDIATE");
    },
    async commitTransaction() {
      db.exec("COMMIT");
    },
    async rollbackTransaction() {
      db.exec("ROLLBACK");
    },
  };
  return { nativeDb: db, executor };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TS1 = "2026-01-01T10:00:00Z";
const TS2 = "2026-01-01T11:00:00Z";

const sampleHousehold = (): HouseholdRecord => ({
  id: id(1),
  server_id: null,
  house_name: "Synthetic House",
  building_number: "10A",
  village_or_ward: "Ward 0",
  primary_facility_id: null,
  consent_recorded_at: null,
  head_person_id: null,
  sync_state: "Draft",
  created_at: TS1,
  updated_at: TS1,
});

const samplePerson = (): PersonRecord => ({
  id: id(2),
  server_id: null,
  household_id: id(1),
  full_name: "Synthetic Person",
  date_of_birth: "1990-05-01",
  sex: "female",
  relationship_to_head: "self",
  blood_group: "unknown",
  phone: null,
  email: null,
  email_verified_at: null,
  is_pregnant: false,
  status: "active",
  status_date: null,
  visible_to_head: true,
  notes_for_doctor: null,
  sync_state: "Draft",
  created_at: TS1,
  updated_at: TS1,
});

const sampleVisit = (): VisitRecord => ({
  id: id(3),
  server_id: null,
  household_id: id(1),
  worker_id: null,
  facility_id: null,
  visited_at: TS1,
  notes: "Synthetic check",
  sync_state: "Draft",
  created_at: TS1,
  updated_at: TS1,
});

const sampleEncounter = (): EncounterRecord => ({
  id: id(4),
  server_id: null,
  visit_id: id(3),
  person_id: id(2),
  symptoms_text: null,
  medicine_changes: null,
  referral_flag: false,
  follow_up_date: "2026-07-01",
  sync_state: "Draft",
  created_at: TS1,
  updated_at: TS1,
});

const sampleObservation = (overrides: Partial<ObservationRecord> = {}): ObservationRecord => ({
  id: id(5),
  server_id: null,
  encounter_id: id(4),
  type: "pulse",
  value: 72,
  value_secondary: null,
  unit: "test-unit",
  glucose_context: null,
  measured_at: TS1,
  source: "manual",
  device_id: null,
  client_id: id(5),
  amends_id: null,
  sync_state: "Draft",
  created_at: TS1,
  ...overrides,
});

const baseItem = (n: number) => ({
  client_id: id(n),
  client_timestamp: TS1,
  operation: "create" as const,
});

const syncItems: SyncItem[] = [
  {
    ...baseItem(1),
    kind: "household",
    data: { house_name: "Synthetic House", building_number: "10A", village_or_ward: "Ward 0" },
  },
  {
    ...baseItem(2),
    kind: "person",
    household_client_id: id(1),
    data: {
      full_name: "Synthetic Person",
      date_of_birth: "1990-05-01",
      sex: "female",
      relationship_to_head: "self",
      blood_group: "unknown",
    },
  },
  {
    ...baseItem(3),
    kind: "visit",
    data: { household_client_id: id(1), visited_at: TS1, people_present_client_ids: [id(2)] },
  },
  {
    ...baseItem(4),
    kind: "encounter",
    data: { visit_client_id: id(3), person_client_id: id(2), referral_flag: false },
  },
  {
    ...baseItem(5),
    kind: "observation",
    data: {
      encounter_client_id: id(4),
      observation: {
        type: "pulse",
        value: 72,
        unit: "test-unit",
        measured_at: TS1,
        source: "manual",
        client_id: id(5),
      },
    },
  },
];

describe("schema migrations", () => {
  it("migrates from v1 to v2 without losing queued entries and is idempotent", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      expect(await runMigrations(executor, MIGRATIONS.slice(0, 1), () => TS1)).toBe(1);
      await executor.run(
        `INSERT INTO sync_queue (
          local_id, kind, operation, payload_json, state, attempts,
          server_id, retry_at, failure, client_timestamp, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id(1), "household", "create", JSON.stringify(syncItems[0]), "Queued", 0, null, null, null, TS1, TS1, TS1],
      );

      expect(await runMigrations(executor, MIGRATIONS, () => TS2)).toBe(SCHEMA_VERSION);
      expect(await getSchemaVersion(executor)).toBe(2);
      // Re-running is a no-op.
      expect(await runMigrations(executor, MIGRATIONS, () => TS2)).toBe(2);

      const cols = await executor.query<{ name: string }>(`PRAGMA table_info(sync_queue)`);
      expect(cols.some((c) => c.name === "server_received_at")).toBe(true);

      const repo = createRepository(executor, () => TS2);
      const entries = await repo.list();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ item: syncItems[0], state: "Queued", attempts: 0 });
    } finally {
      nativeDb.close();
    }
  });

  it("rolls back a failing migration and leaves the previous version intact", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      await runMigrations(executor, MIGRATIONS.slice(0, 1), () => TS1);
      const badMigrations = [
        ...MIGRATIONS.slice(0, 1),
        { version: 2, statements: [`CREATE TABLE ok_table (id TEXT)`, `INVALID SQL STATEMENT`] },
      ];
      await expect(runMigrations(executor, badMigrations, () => TS2)).rejects.toThrow();
      expect(await getSchemaVersion(executor)).toBe(1);
      const tables = await executor.query<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ok_table'`,
      );
      expect(tables).toEqual([]);
    } finally {
      nativeDb.close();
    }
  });
});

describe("local repository", () => {
  it("stores and reads all core tables with real backend column names", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      await runMigrations(executor);
      const repo = createRepository(executor, () => TS1);

      await repo.upsertHousehold(sampleHousehold());
      await repo.upsertPerson(samplePerson());
      await repo.upsertVisit(sampleVisit());
      await repo.upsertEncounter(sampleEncounter());
      await repo.insertObservation(sampleObservation());
      await repo.insertObservation(
        sampleObservation({
          id: id(6),
          client_id: id(6),
          value: 74,
          measured_at: TS2,
          amends_id: id(5),
        }),
      );

      expect(await repo.getHousehold(id(1))).toMatchObject({
        house_name: "Synthetic House",
        building_number: "10A",
        village_or_ward: "Ward 0",
      });
      const person = await repo.getPerson(id(2));
      expect(person).toMatchObject({
        full_name: "Synthetic Person",
        is_pregnant: false,
        visible_to_head: true,
        status: "active",
      });
      await repo.updatePersonStatus(id(2), "moved", "2026-02-01", TS2);
      expect(await repo.getPerson(id(2))).toMatchObject({
        status: "moved",
        status_date: "2026-02-01",
      });

      expect(await repo.listVisitsByHousehold(id(1))).toHaveLength(1);
      expect(await repo.listEncountersByVisit(id(3))).toMatchObject([
        { visit_id: id(3), person_id: id(2), referral_flag: false, follow_up_date: "2026-07-01" },
      ]);
      const observations = await repo.listObservationsByEncounter(id(4));
      expect(observations).toHaveLength(2);
      expect(observations[1].amends_id).toBe(id(5));

      // No destructive methods exposed for people or observations.
      expect("deletePerson" in repo).toBe(false);
      expect("updateObservation" in repo).toBe(false);
      expect("deleteObservation" in repo).toBe(false);
    } finally {
      nativeDb.close();
    }
  });

  it("enforces foreign keys, unique constraints, and observation check constraints", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      await runMigrations(executor);
      const repo = createRepository(executor, () => TS1);

      // Missing parent household rejected.
      await expect(repo.upsertPerson(samplePerson())).rejects.toThrow();

      await repo.upsertHousehold(sampleHousehold());
      await repo.upsertPerson(samplePerson());
      await repo.upsertVisit(sampleVisit());
      await repo.upsertEncounter(sampleEncounter());

      // Duplicate (visit_id, person_id) encounter with a different local id rejected.
      await expect(repo.upsertEncounter({ ...sampleEncounter(), id: id(99) })).rejects.toThrow();

      // Glucose without glucose_context rejected.
      await expect(
        repo.insertObservation(sampleObservation({ id: id(10), client_id: id(10), type: "glucose", glucose_context: null })),
      ).rejects.toThrow();

      // Non-glucose with glucose_context rejected.
      await expect(
        repo.insertObservation(sampleObservation({ id: id(11), client_id: id(11), type: "pulse", glucose_context: "fasting" })),
      ).rejects.toThrow();

      // Device source without device_id rejected.
      await expect(
        repo.insertObservation(sampleObservation({ id: id(12), client_id: id(12), source: "device", device_id: null })),
      ).rejects.toThrow();

      // Manual source with device_id rejected.
      await expect(
        repo.insertObservation(sampleObservation({ id: id(13), client_id: id(13), source: "manual", device_id: id(90) })),
      ).rejects.toThrow();

      // Blood pressure without value_secondary rejected.
      await expect(
        repo.insertObservation(sampleObservation({ id: id(14), client_id: id(14), type: "blood_pressure", value_secondary: null })),
      ).rejects.toThrow();

      // Restrict deleting a household that still has people.
      await expect(executor.run(`DELETE FROM households WHERE id = ?`, [id(1)])).rejects.toThrow();
    } finally {
      nativeDb.close();
    }
  });

  it("rolls back queue batch writes atomically if one entry fails", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      await runMigrations(executor);
      const repo = createRepository(executor, () => TS1);
      const valid: QueueEntry = { item: syncItems[0], state: "Queued", attempts: 0 };
      const invalid: QueueEntry = {
        item: syncItems[1],
        state: "Queued",
        attempts: -1, // violates CHECK (attempts >= 0)
      };

      await expect(repo.put([valid, invalid])).rejects.toThrow();
      expect(await repo.list()).toEqual([]);
    } finally {
      nativeDb.close();
    }
  });

  it("persists the existing sync queue and recovers interrupted sends across restarts", async () => {
    const { nativeDb, executor } = openTestExecutor();
    try {
      await runMigrations(executor);
      const repo1 = createRepository(executor, () => TS1);

      await repo1.upsertHousehold(sampleHousehold());
      await repo1.upsertPerson(samplePerson());
      await repo1.upsertVisit(sampleVisit());
      await repo1.upsertEncounter(sampleEncounter());
      await repo1.insertObservation(sampleObservation());

      await repo1.put(syncItems.map((item) => ({ item, state: "Queued", attempts: 0 })));
      // Simulate an app crash mid-send for the household item.
      await repo1.put([{ item: syncItems[0], state: "Syncing", attempts: 1 }]);

      // Simulate restart with a fresh repository instance over the same SQLite DB.
      const repo2 = createRepository(executor, () => TS2);
      await recoverInterrupted(repo2);

      const send = vi.fn(async (items: SyncItem[]) =>
        items.map((item, idx) => ({
          client_id: item.client_id,
          status: "created" as const,
          server_id: id(100 + idx),
          server_received_at: TS2,
        })),
      );

      const syncNow = createSyncRunner(repo2, send, () => 1_000);
      await syncNow();
      expect(send).toHaveBeenCalledTimes(1);

      // Simulate another restart: confirmed items stay Synced and are not resent.
      const repo3 = createRepository(executor, () => TS2);
      await createSyncRunner(repo3, send, () => 2_000)();
      expect(send).toHaveBeenCalledTimes(1);

      const rows = await repo3.list();
      expect(rows).toHaveLength(5);
      for (const row of rows) {
        expect(row.state).toBe("Synced");
        expect(row.serverId).toBeTruthy();
        expect(row.receivedAt).toBe(TS2);
      }

      // Entity sync metadata was kept consistent in the same transaction.
      expect(await repo3.getHousehold(id(1))).toMatchObject({ sync_state: "Synced", server_id: id(100) });
      expect(await repo3.getObservation(id(5))).toMatchObject({
        sync_state: "Synced",
        server_id: id(104),
        value: 72,
      });

      // Confirm created_at was preserved on queue updates.
      const raw = await executor.query<{ local_id: string; created_at: string; updated_at: string }>(
        `SELECT local_id, created_at, updated_at FROM sync_queue WHERE local_id = ?`,
        [id(1)],
      );
      expect(raw[0]).toEqual({ local_id: id(1), created_at: TS1, updated_at: TS2 });
    } finally {
      nativeDb.close();
    }
  });
});
