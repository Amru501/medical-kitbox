// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createRepository } from "../db/repository";
import { runMigrations, type SqlExecutor, type SqlValue } from "../db/schema";
import { createSyncRunner, recoverInterrupted, type SyncItem } from "../sync/queue";
import {
  cacheServerHouseholdDetail,
  cacheServerHouseholds,
  createHouseholdLocal,
  createPersonLocal,
  getLocalHouseholdDetail,
  listLocalHouseholds,
  updateHouseholdLocal,
  updatePersonLocal,
} from "./localHouseholds";

type NativeStatement = {
  run: (...params: SqlValue[]) => unknown;
  all: (...params: SqlValue[]) => Record<string, unknown>[];
};
type NativeDatabase = {
  exec: (sql: string) => void;
  prepare: (sql: string) => NativeStatement;
  close: () => void;
};
const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (path: string) => NativeDatabase;
};

function openTestDb(path = ":memory:") {
  const nativeDb = new DatabaseSync(path);
  nativeDb.exec("PRAGMA foreign_keys = ON");
  const executor: SqlExecutor = {
    async execute(sql) { nativeDb.exec(sql); },
    async run(sql, params = []) { nativeDb.prepare(sql).run(...params); },
    async query<T extends Record<string, unknown>>(sql: string, params: SqlValue[] = []) {
      return nativeDb.prepare(sql).all(...params) as T[];
    },
    async beginTransaction() { nativeDb.exec("BEGIN IMMEDIATE"); },
    async commitTransaction() { nativeDb.exec("COMMIT"); },
    async rollbackTransaction() { nativeDb.exec("ROLLBACK"); },
  };
  return { nativeDb, executor };
}

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = "2026-05-01T10:00:00Z";
const T2 = "2026-05-01T10:05:00Z";
const T3 = "2026-05-01T10:10:00Z";

describe("local-first households and members (W4c)", () => {
  it("saves household and member locally as Queued, triggers sync, and maps server IDs", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);
      const syncNow = vi.fn(async () => {});

      const household = await createHouseholdLocal(
        repo,
        { house_name: "River House", building_number: "12", village_or_ward: "Ward 1" },
        { syncNow, makeId: () => uuid(1), now: () => T1 },
      );
      expect(household).toMatchObject({ id: uuid(1), server_id: null, sync_state: "Queued" });
      expect(syncNow).toHaveBeenCalledTimes(1);

      const person = await createPersonLocal(
        repo,
        household.id,
        {
          full_name: "Synthetic Member",
          date_of_birth: "1995-03-01",
          sex: "female",
          relationship_to_head: "self",
          blood_group: "unknown",
        },
        { syncNow, makeId: () => uuid(2), now: () => T1 },
      );
      expect(person).toMatchObject({ id: uuid(2), server_id: null, sync_state: "Queued" });
      expect(syncNow).toHaveBeenCalledTimes(2);

      // Run existing sync runner against the real SQLite repository.
      const send = vi.fn(async (items: SyncItem[]) =>
        items.map((item) => ({
          client_id: item.client_id,
          status: "created" as const,
          server_id: item.kind === "household" ? uuid(101) : uuid(102),
          server_received_at: T2,
        })),
      );
      await createSyncRunner(repo, send, () => 1_000)();

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0].map((i) => i.kind)).toEqual(["household", "person"]);

      const detail = await getLocalHouseholdDetail(repo, household.id);
      expect(detail).toMatchObject({ id: uuid(1), server_id: uuid(101), sync_state: "Synced" });
      expect(detail?.people[0]).toMatchObject({ id: uuid(2), server_id: uuid(102), sync_state: "Synced" });
    } finally {
      nativeDb.close();
    }
  });

  it("queues update with target_id/base_updated_at for synced records and preserves Needs review on conflict", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      await repo.upsertHousehold({
        id: uuid(1),
        server_id: uuid(101),
        house_name: "Old Name",
        building_number: "1",
        village_or_ward: "Ward 1",
        primary_facility_id: uuid(9),
        consent_recorded_at: null,
        head_person_id: null,
        sync_state: "Synced",
        created_at: T1,
        updated_at: T1,
      });
      await repo.upsertPerson({
        id: uuid(2),
        server_id: uuid(102),
        household_id: uuid(1),
        full_name: "Old Person",
        date_of_birth: "1990-01-01",
        sex: "male",
        relationship_to_head: "self",
        blood_group: "unknown",
        phone: null,
        email: null,
        email_verified_at: null,
        is_pregnant: null,
        status: "active",
        status_date: null,
        visible_to_head: true,
        notes_for_doctor: null,
        sync_state: "Synced",
        created_at: T1,
        updated_at: T1,
      });

      // Seed the prior Synced create receipt for the household so planBatch knows the parent is synced.
      await repo.put([
        {
          item: {
            client_id: uuid(1),
            client_timestamp: T1,
            operation: "create",
            kind: "household",
            data: { house_name: "Old Name", building_number: "1", village_or_ward: "Ward 1" },
          },
          state: "Synced",
          attempts: 1,
          serverId: uuid(101),
          receivedAt: T1,
        },
      ]);

      await updateHouseholdLocal(
        repo,
        uuid(1),
        { house_name: "New Name", building_number: "1", village_or_ward: "Ward 1" },
        { makeId: () => uuid(11), now: () => T2 },
      );
      await updatePersonLocal(
        repo,
        uuid(2),
        {
          full_name: "New Person",
          date_of_birth: "1990-01-01",
          sex: "male",
          relationship_to_head: "self",
          blood_group: "unknown",
        },
        { makeId: () => uuid(12), now: () => T2 },
      );

      expect(await repo.getHousehold(uuid(1))).toMatchObject({ house_name: "New Name", sync_state: "Queued" });
      expect(await repo.getPerson(uuid(2))).toMatchObject({ full_name: "New Person", sync_state: "Queued" });

      const queue = (await repo.list()).filter((e) => e.item.operation === "update");
      expect(queue.map((e) => [e.item.operation, e.item.target_id, e.item.base_updated_at])).toEqual([
        ["update", uuid(101), T1],
        ["update", uuid(102), T1],
      ]);

      // Simulate server conflict on household update and success on person update.
      await createSyncRunner(
        repo,
        async () => [
          { client_id: uuid(11), status: "conflict", server_id: uuid(101) },
          { client_id: uuid(12), status: "created", server_id: uuid(102), server_received_at: T3 },
        ],
        () => 2_000,
      )();

      expect(await repo.getHousehold(uuid(1))).toMatchObject({ sync_state: "Needs review", server_id: uuid(101) });
      expect(await repo.getPerson(uuid(2))).toMatchObject({ sync_state: "Synced", server_id: uuid(102) });
    } finally {
      nativeDb.close();
    }
  });

  it("never overwrites unsynced local records when caching server responses", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      await repo.upsertHousehold({
        id: uuid(1),
        server_id: uuid(101),
        house_name: "Local Unsynced Name",
        building_number: "1",
        village_or_ward: "Ward 1",
        primary_facility_id: uuid(9),
        consent_recorded_at: null,
        head_person_id: null,
        sync_state: "Queued",
        created_at: T1,
        updated_at: T2,
      });

      await cacheServerHouseholds(repo, [
        {
          id: uuid(101),
          house_name: "Stale Server Name",
          building_number: "1",
          village_or_ward: "Ward 1",
          primary_facility_id: uuid(9),
          consent_recorded_at: null,
          head_person_id: null,
          created_at: T1,
          updated_at: T1,
        },
        {
          id: uuid(202),
          house_name: "Server Only House",
          building_number: "2",
          village_or_ward: "Ward 2",
          primary_facility_id: uuid(9),
          consent_recorded_at: null,
          head_person_id: null,
          created_at: T1,
          updated_at: T1,
        },
      ]);

      const rows = await listLocalHouseholds(repo);
      const localMatch = rows.find((r) => r.server_id === uuid(101));
      const serverOnly = rows.find((r) => r.server_id === uuid(202));
      expect(localMatch).toMatchObject({ id: uuid(1), house_name: "Local Unsynced Name", sync_state: "Queued" });
      expect(serverOnly).toMatchObject({ id: uuid(202), house_name: "Server Only House", sync_state: "Synced" });

      await cacheServerHouseholdDetail(repo, {
        id: uuid(101),
        house_name: "Stale Server Name",
        building_number: "1",
        village_or_ward: "Ward 1",
        primary_facility_id: uuid(9),
        consent_recorded_at: null,
        head_person_id: null,
        created_at: T1,
        updated_at: T1,
        people: [
          {
            id: uuid(303),
            household_id: uuid(101),
            full_name: "Server Person",
            date_of_birth: "2000-01-01",
            sex: "female",
            relationship_to_head: "daughter",
            blood_group: "unknown",
            phone: null,
            email: null,
            email_verified_at: null,
            is_pregnant: null,
            status: "active",
            status_date: null,
            visible_to_head: true,
            notes_for_doctor: null,
            created_at: T1,
            updated_at: T1,
          },
        ],
      });

      const detail = await getLocalHouseholdDetail(repo, uuid(1));
      expect(detail?.people[0]).toMatchObject({ id: uuid(303), household_id: uuid(1), sync_state: "Synced" });
    } finally {
      nativeDb.close();
    }
  });

  it("edits unsynced household and member before sync using the same create client_id", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      const household = await createHouseholdLocal(
        repo,
        { house_name: "Initial House", building_number: "1", village_or_ward: "Ward A" },
        { makeId: () => uuid(1), now: () => T1 },
      );
      const person = await createPersonLocal(
        repo,
        household.id,
        {
          full_name: "Initial Member",
          date_of_birth: "1992-04-01",
          sex: "female",
          relationship_to_head: "self",
          blood_group: "O+",
        },
        { makeId: () => uuid(2), now: () => T1 },
      );

      // Edit both before sync runs.
      await updateHouseholdLocal(
        repo,
        household.id,
        { house_name: "Edited House", building_number: "1B", village_or_ward: "Ward A" },
        { now: () => T2 },
      );
      await updatePersonLocal(
        repo,
        person.id,
        {
          full_name: "Edited Member",
          date_of_birth: "1992-04-01",
          sex: "female",
          relationship_to_head: "self",
          blood_group: "A+",
        },
        { now: () => T2 },
      );

      const queued = await repo.list();
      expect(queued).toHaveLength(2);
      expect(queued.map((e) => [e.item.client_id, e.item.operation, e.state])).toEqual([
        [uuid(1), "create", "Queued"],
        [uuid(2), "create", "Queued"],
      ]);

      const send = vi.fn(async (items: SyncItem[]) =>
        items.map((item) => ({
          client_id: item.client_id,
          status: "created" as const,
          server_id: item.kind === "household" ? uuid(501) : uuid(502),
          server_received_at: T3,
        })),
      );
      await createSyncRunner(repo, send, () => 3_000)();

      expect(send).toHaveBeenCalledTimes(1);
      const sentItems = send.mock.calls[0][0];
      expect(sentItems[0]).toMatchObject({
        client_id: uuid(1),
        kind: "household",
        data: { house_name: "Edited House", building_number: "1B", village_or_ward: "Ward A" },
      });
      expect(sentItems[1]).toMatchObject({
        client_id: uuid(2),
        kind: "person",
        data: { full_name: "Edited Member", blood_group: "A+" },
      });

      const detail = await getLocalHouseholdDetail(repo, uuid(1));
      expect(detail).toMatchObject({ house_name: "Edited House", server_id: uuid(501), sync_state: "Synced" });
      expect(detail?.people[0]).toMatchObject({ full_name: "Edited Member", server_id: uuid(502), sync_state: "Synced" });
    } finally {
      nativeDb.close();
    }
  });

  it("persists queued households, members, and sync mappings across DB restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kitbox-w4c-"));
    const dbPath = join(dir, "worker.db");
    try {
      // Session 1: save offline and close.
      const first = openTestDb(dbPath);
      await runMigrations(first.executor, undefined, () => T1);
      const repo1 = createRepository(first.executor, () => T1);
      await createHouseholdLocal(
        repo1,
        { house_name: "Restart House", building_number: "9", village_or_ward: "North" },
        { makeId: () => uuid(10), now: () => T1 },
      );
      await createPersonLocal(
        repo1,
        uuid(10),
        {
          full_name: "Restart Member",
          date_of_birth: "1988-08-08",
          sex: "male",
          relationship_to_head: "self",
          blood_group: "B+",
        },
        { makeId: () => uuid(11), now: () => T1 },
      );
      first.nativeDb.close();

      // Session 2: reopen, recover interrupted items, verify persistence, then sync.
      const second = openTestDb(dbPath);
      await runMigrations(second.executor, undefined, () => T2);
      const repo2 = createRepository(second.executor, () => T2);
      await recoverInterrupted(repo2);

      const beforeSync = await getLocalHouseholdDetail(repo2, uuid(10));
      expect(beforeSync).toMatchObject({ house_name: "Restart House", sync_state: "Queued", server_id: null });
      expect(beforeSync?.people[0]).toMatchObject({ full_name: "Restart Member", sync_state: "Queued", server_id: null });

      await createSyncRunner(
        repo2,
        async (items) =>
          items.map((item) => ({
            client_id: item.client_id,
            status: "created" as const,
            server_id: item.kind === "household" ? uuid(601) : uuid(602),
            server_received_at: T2,
          })),
        () => 4_000,
      )();
      second.nativeDb.close();

      // Session 3: reopen and confirm Synced state + server IDs persisted.
      const third = openTestDb(dbPath);
      const repo3 = createRepository(third.executor, () => T3);
      const afterRestart = await getLocalHouseholdDetail(repo3, uuid(10));
      expect(afterRestart).toMatchObject({ server_id: uuid(601), sync_state: "Synced" });
      expect(afterRestart?.people[0]).toMatchObject({ server_id: uuid(602), sync_state: "Synced" });
      third.nativeDb.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("allows adding a member locally to a household already on the server and syncing it", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      await cacheServerHouseholds(repo, [
        {
          id: uuid(701),
          house_name: "Server House",
          building_number: "4",
          village_or_ward: "Ward 4",
          primary_facility_id: uuid(9),
          consent_recorded_at: null,
          head_person_id: null,
          created_at: T1,
          updated_at: T1,
        },
      ]);

      const person = await createPersonLocal(
        repo,
        uuid(701),
        {
          full_name: "New Offline Member",
          date_of_birth: "2001-01-15",
          sex: "female",
          relationship_to_head: "sister",
          blood_group: "unknown",
        },
        { makeId: () => uuid(702), now: () => T2 },
      );
      expect(person.sync_state).toBe("Queued");

      const send = vi.fn(async (items: SyncItem[]) =>
        items.map((item) => ({
          client_id: item.client_id,
          status: "created" as const,
          server_id: uuid(703),
          server_received_at: T3,
        })),
      );
      await createSyncRunner(repo, send, () => 5_000)();

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toHaveLength(1);
      expect(send.mock.calls[0][0][0]).toMatchObject({
        client_id: uuid(702),
        kind: "person",
        household_client_id: uuid(701),
      });
      expect(await repo.getPerson(uuid(702))).toMatchObject({ server_id: uuid(703), sync_state: "Synced" });
    } finally {
      nativeDb.close();
    }
  });
});
