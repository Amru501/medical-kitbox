// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { createRepository } from "../db/repository";
import { runMigrations, type SqlExecutor, type SqlValue } from "../db/schema";
import { createHouseholdLocal, createPersonLocal } from "../households/localHouseholds";
import { createSyncRunner, type SyncItem } from "../sync/queue";
import { clinicalPolicy } from "./clinicalPolicy";
import { prepareVisit } from "./saveVisit";
import { saveVisitLocal } from "./saveVisitLocal";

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
const T1 = "2026-05-01T10:00:00Z";
const T2 = "2026-05-01T10:05:00Z";

describe("local-first visits for a still-queued household (W4d)", () => {
  it("writes visit, new member, encounters, and observations in one transaction and syncs in parent order", async () => {
    const origPulse = { ...clinicalPolicy.readings.pulse };
    const origGlucose = { ...clinicalPolicy.readings.glucose };
    // Synthetic test rules only.
    clinicalPolicy.readings.pulse = { unit: "bpm-test", minimum: 30, maximum: 220 };
    clinicalPolicy.readings.glucose = { unit: "mg-test", minimum: 20, maximum: 600 };

    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);
      const syncNow = vi.fn(async () => {});

      // Household and existing member are still Queued (never synced yet).
      const household = await createHouseholdLocal(
        repo,
        { house_name: "Queued House", building_number: "9", village_or_ward: "West Ward" },
        { makeId: () => uuid(1), now: () => T1 },
      );
      const existingMember = await createPersonLocal(
        repo,
        household.id,
        {
          full_name: "Existing Member",
          date_of_birth: "1990-01-01",
          sex: "female",
          relationship_to_head: "self",
          blood_group: "unknown",
        },
        { makeId: () => uuid(2), now: () => T1 },
      );

      let obsSeq = 10;
      const prepared = prepareVisit(
        {
          householdId: household.id,
          people: [existingMember],
          presentIds: [existingMember.id, uuid(3)],
          newMembers: [
            {
              localId: uuid(3),
              person: {
                full_name: "New Baby Synthetic",
                date_of_birth: "2026-04-01",
                sex: "unspecified",
                relationship_to_head: "child",
                blood_group: "unknown",
              },
              eventType: "birth",
              eventDate: "2026-04-01",
              present: true,
            },
          ],
          events: [],
          encounters: {
            [existingMember.id]: {
              symptoms: "Synthetic headache",
              medicineChanges: "None",
              referral: true,
              followUp: "2026-06-01",
              readings: {
                pulse: { value: "74", context: "", measuredAt: T1 },
                glucose: { value: "105", context: "fasting", measuredAt: T1 },
              },
            },
          },
          visitedAt: T1,
        },
        () => uuid(obsSeq++),
      );

      let bundleSeq = 20;
      const saved = await saveVisitLocal(repo, prepared, {
        syncNow,
        makeId: () => uuid(bundleSeq++),
        now: () => T1,
      });

      expect(saved.visitId).toBe(uuid(20));
      expect(saved.queuedCount).toBe(6); // 1 new person + 1 visit + 2 encounters + 2 observations
      expect(syncNow).toHaveBeenCalledTimes(1);

      expect(await repo.listVisitsByHousehold(household.id)).toMatchObject([
        { id: uuid(20), household_id: household.id, sync_state: "Queued" },
      ]);
      expect(await repo.listEncountersByVisit(uuid(20))).toHaveLength(2);
      expect(await repo.listObservationsByEncounter(uuid(21))).toHaveLength(2);

      // Run existing sync runner: household (still queued) must go before people, visit, encounters, observations.
      const send = vi.fn(async (items: SyncItem[]) =>
        items.map((item, idx) => ({
          client_id: item.client_id,
          status: "created" as const,
          server_id: uuid(500 + idx),
          server_received_at: T2,
        })),
      );
      await createSyncRunner(repo, send, () => 1_000)();

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0].map((item) => item.kind)).toEqual([
        "household",
        "person",
        "person",
        "visit",
        "encounter",
        "encounter",
        "observation",
        "observation",
      ]);

      expect(await repo.getHousehold(household.id)).toMatchObject({ sync_state: "Synced", server_id: uuid(500) });
      expect(await repo.getVisit(uuid(20))).toMatchObject({ sync_state: "Synced", server_id: uuid(503) });
      expect(await repo.getEncounter(uuid(21))).toMatchObject({ sync_state: "Synced", server_id: uuid(504) });
      const obsAfter = await repo.listObservationsByEncounter(uuid(21));
      expect(obsAfter.every((o) => o.sync_state === "Synced" && o.server_id !== null)).toBe(true);
    } finally {
      clinicalPolicy.readings.pulse = origPulse;
      clinicalPolicy.readings.glucose = origGlucose;
      nativeDb.close();
    }
  });

  it("rolls back the entire visit bundle if any observation violates a DB constraint", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      const household = await createHouseholdLocal(
        repo,
        { house_name: "Rollback House", building_number: "1", village_or_ward: "Ward 0" },
        { makeId: () => uuid(1), now: () => T1 },
      );
      const member = await createPersonLocal(
        repo,
        household.id,
        {
          full_name: "Member",
          date_of_birth: "1992-01-01",
          sex: "male",
          relationship_to_head: "self",
          blood_group: "unknown",
        },
        { makeId: () => uuid(2), now: () => T1 },
      );

      await expect(
        repo.saveVisitBundle({
          visit: {
            id: uuid(30),
            server_id: null,
            household_id: household.id,
            worker_id: null,
            facility_id: null,
            visited_at: T1,
            notes: null,
            sync_state: "Queued",
            created_at: T1,
            updated_at: T1,
          },
          encounters: [{
            id: uuid(31),
            server_id: null,
            visit_id: uuid(30),
            person_id: member.id,
            symptoms_text: null,
            medicine_changes: null,
            referral_flag: false,
            follow_up_date: null,
            sync_state: "Queued",
            created_at: T1,
            updated_at: T1,
          }],
          observations: [{
            id: uuid(32),
            server_id: null,
            encounter_id: uuid(31),
            type: "glucose",
            value: 100,
            value_secondary: null,
            unit: "mg-test",
            glucose_context: null, // violates CHECK constraint
            measured_at: T1,
            source: "manual",
            device_id: null,
            client_id: uuid(32),
            amends_id: null,
            sync_state: "Queued",
            created_at: T1,
          }],
          queueEntries: [],
        }),
      ).rejects.toThrow();

      expect(await repo.listVisitsByHousehold(household.id)).toEqual([]);
      expect(await repo.listEncountersByVisit(uuid(30))).toEqual([]);
      expect(await repo.listObservationsByEncounter(uuid(31))).toEqual([]);
    } finally {
      nativeDb.close();
    }
  });
});
