// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { createRepository } from "../db/repository";
import { runMigrations, type SqlExecutor, type SqlValue } from "../db/schema";
import {
  createHouseholdLocal,
  createPersonLocal,
  getLocalHouseholdDetail,
  listLocalHouseholds,
  updateHouseholdLocal,
} from "../households/localHouseholds";
import { pullAssignedData, removeUnassignedSyncedHouseholds, type PullFetcher } from "./pull";
import { createSyncRunner, type SyncItem } from "./queue";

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

function openTestDb() {
  const nativeDb = new DatabaseSync(":memory:");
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
const NOW_ISO = "2026-06-15T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);
const RECENT_ISO = "2026-06-01T12:00:00.000Z"; // 14 days ago
const OLD_ISO = "2026-04-01T12:00:00.000Z"; // 75 days ago

function makeHouseholdSummary(id: string, name: string) {
  return {
    id,
    house_name: name,
    building_number: "1",
    village_or_ward: "Ward 1",
    primary_facility_id: uuid(99),
    consent_recorded_at: null,
    head_person_id: null,
    created_at: OLD_ISO,
    updated_at: RECENT_ISO,
  };
}

function makePerson(id: string, householdId: string, name: string) {
  return {
    id,
    household_id: householdId,
    full_name: name,
    date_of_birth: "1990-01-01",
    sex: "female",
    relationship_to_head: "self",
    blood_group: "unknown",
    phone: null,
    email: null,
    email_verified_at: null,
    is_pregnant: null,
    status: "active" as const,
    status_date: null,
    visible_to_head: true,
    notes_for_doctor: null,
    created_at: OLD_ISO,
    updated_at: RECENT_ISO,
  };
}

describe("pullAssignedData, purge, conflicts, and unassigned cleanup (W4f)", () => {
  it("downloads assigned households, members, and only last 30 days of visits", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => NOW_ISO);
      const repo = createRepository(executor, () => NOW_ISO);

      const fetcher: PullFetcher = {
        fetchAllHouseholds: vi.fn(async () => [makeHouseholdSummary(uuid(1), "Assigned House")]),
        getHousehold: vi.fn(async () => ({
          ...makeHouseholdSummary(uuid(1), "Assigned House"),
          people: [makePerson(uuid(2), uuid(1), "Assigned Member")],
        })),
        fetchPersonVisits: vi.fn(async () => [
          {
            visit: {
              id: uuid(10),
              household_id: uuid(1),
              worker_id: uuid(88),
              facility_id: uuid(99),
              visited_at: RECENT_ISO,
              notes: "Recent visit",
            },
            encounter: null,
          },
          {
            visit: {
              id: uuid(11),
              household_id: uuid(1),
              worker_id: uuid(88),
              facility_id: uuid(99),
              visited_at: OLD_ISO,
              notes: "Old visit",
            },
            encounter: null,
          },
        ]),
      };

      const result = await pullAssignedData(repo, fetcher, { nowMs: () => NOW_MS });
      expect(result).toMatchObject({
        householdsDownloaded: 1,
        visitsCached: 1,
        visitsPurged: 0,
        unassignedRemoved: 0,
      });

      const detail = await getLocalHouseholdDetail(repo, uuid(1));
      expect(detail?.house_name).toBe("Assigned House");
      expect(detail?.people).toHaveLength(1);
      const visits = await repo.listVisitsByHousehold(uuid(1));
      expect(visits.map((v) => v.id)).toEqual([uuid(10)]);
    } finally {
      nativeDb.close();
    }
  });

  it("purges synced visits older than 30 days but never purges unsynced visits", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => NOW_ISO);
      const repo = createRepository(executor, () => NOW_ISO);

      await repo.upsertHousehold({
        id: uuid(1),
        server_id: uuid(1),
        house_name: "House",
        building_number: "1",
        village_or_ward: "Ward 1",
        primary_facility_id: uuid(99),
        consent_recorded_at: null,
        head_person_id: null,
        sync_state: "Synced",
        created_at: OLD_ISO,
        updated_at: RECENT_ISO,
      });
      await repo.upsertVisit({
        id: uuid(20),
        server_id: uuid(20),
        household_id: uuid(1),
        worker_id: null,
        facility_id: null,
        visited_at: OLD_ISO,
        notes: "Old synced",
        sync_state: "Synced",
        created_at: OLD_ISO,
        updated_at: OLD_ISO,
      });
      await repo.upsertVisit({
        id: uuid(21),
        server_id: null,
        household_id: uuid(1),
        worker_id: null,
        facility_id: null,
        visited_at: OLD_ISO,
        notes: "Old unsynced",
        sync_state: "Queued",
        created_at: OLD_ISO,
        updated_at: OLD_ISO,
      });

      const fetcher: PullFetcher = {
        fetchAllHouseholds: async () => [makeHouseholdSummary(uuid(1), "House")],
        getHousehold: async () => ({ ...makeHouseholdSummary(uuid(1), "House"), people: [] }),
        fetchPersonVisits: async () => [],
      };

      const result = await pullAssignedData(repo, fetcher, { nowMs: () => NOW_MS });
      expect(result.visitsPurged).toBe(1);

      const remaining = await repo.listVisitsByHousehold(uuid(1));
      expect(remaining.map((v) => v.id)).toEqual([uuid(21)]);
      expect(remaining[0].sync_state).toBe("Queued");
    } finally {
      nativeDb.close();
    }
  });

  it("never overwrites Needs review conflicts or unsynced edits when refreshing", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => NOW_ISO);
      const repo = createRepository(executor, () => NOW_ISO);

      await repo.upsertHousehold({
        id: uuid(1),
        server_id: uuid(101),
        house_name: "Conflicted Local Name",
        building_number: "1",
        village_or_ward: "Ward 1",
        primary_facility_id: uuid(99),
        consent_recorded_at: null,
        head_person_id: null,
        sync_state: "Needs review",
        created_at: OLD_ISO,
        updated_at: RECENT_ISO,
      });

      const fetcher: PullFetcher = {
        fetchAllHouseholds: async () => [makeHouseholdSummary(uuid(101), "Server Name")],
        getHousehold: async () => ({ ...makeHouseholdSummary(uuid(101), "Server Name"), people: [] }),
        fetchPersonVisits: async () => [],
      };

      await pullAssignedData(repo, fetcher, { nowMs: () => NOW_MS });
      expect(await repo.getHousehold(uuid(1))).toMatchObject({
        house_name: "Conflicted Local Name",
        sync_state: "Needs review",
      });
    } finally {
      nativeDb.close();
    }
  });

  it("keeps unassigned households while queued items exist, then removes them once synced", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => NOW_ISO);
      const repo = createRepository(executor, () => NOW_ISO);

      const hh = await createHouseholdLocal(
        repo,
        { house_name: "Soon Unassigned", building_number: "5", village_or_ward: "Ward 5" },
        { makeId: () => uuid(1), now: () => RECENT_ISO },
      );
      await createPersonLocal(
        repo,
        hh.id,
        {
          full_name: "Member",
          date_of_birth: "1995-01-01",
          sex: "male",
          relationship_to_head: "self",
          blood_group: "unknown",
        },
        { makeId: () => uuid(2), now: () => RECENT_ISO },
      );

      // First sync creates them on server.
      await createSyncRunner(
        repo,
        async (items: SyncItem[]) =>
          items.map((item) => ({
            client_id: item.client_id,
            status: "created" as const,
            server_id: item.kind === "household" ? uuid(801) : uuid(802),
            server_received_at: RECENT_ISO,
          })),
        () => 1_000,
      )();

      // Now queue a local edit while server no longer assigns this household.
      await updateHouseholdLocal(
        repo,
        hh.id,
        { house_name: "Pending Edit", building_number: "5", village_or_ward: "Ward 5" },
        { makeId: () => uuid(3), now: () => NOW_ISO },
      );

      expect(await removeUnassignedSyncedHouseholds(repo, new Set())).toBe(0);
      expect(await listLocalHouseholds(repo)).toHaveLength(1);

      // Sync the pending edit; now all items for the unassigned household are Synced.
      await createSyncRunner(
        repo,
        async () => [{ client_id: uuid(3), status: "created" as const, server_id: uuid(801), server_received_at: NOW_ISO }],
        () => 2_000,
      )();

      expect(await removeUnassignedSyncedHouseholds(repo, new Set())).toBe(1);
      expect(await listLocalHouseholds(repo)).toEqual([]);
    } finally {
      nativeDb.close();
    }
  });
});
