// @vitest-environment jsdom
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRepository } from "../db/repository";
import { runMigrations, type SqlExecutor, type SqlValue } from "../db/schema";
import { createHouseholdLocal } from "../households/localHouseholds";
import { createSyncRunner, type SyncItem, type SyncResult } from "./queue";
import { scheduleSync, SYNC_INTERVAL_MS } from "./schedule";
import { retryFailedEntries, summarizeQueue } from "./status";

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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("scheduleSync (W4e)", () => {
  it("syncs on app open, on reconnect, and every 5 minutes only when online", () => {
    vi.useFakeTimers();
    let online = true;
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => online,
    });
    const syncNow = vi.fn(async () => {});
    const stop = scheduleSync(syncNow, () => {});

    // App open trigger
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(SYNC_INTERVAL_MS).toBe(300_000);

    // Offline interval should NOT trigger sync
    online = false;
    vi.advanceTimersByTime(SYNC_INTERVAL_MS);
    expect(syncNow).toHaveBeenCalledTimes(1);

    // Reconnect triggers sync immediately
    online = true;
    window.dispatchEvent(new Event("online"));
    expect(syncNow).toHaveBeenCalledTimes(2);

    // Next 5-min tick while online triggers sync
    vi.advanceTimersByTime(SYNC_INTERVAL_MS);
    expect(syncNow).toHaveBeenCalledTimes(3);

    stop();
    vi.advanceTimersByTime(SYNC_INTERVAL_MS);
    expect(syncNow).toHaveBeenCalledTimes(3);
  });
});

describe("sync confirmation, failure safety, and retry (W4e)", () => {
  it("never deletes unsynced data or marks Synced without server confirmation, then retries cleanly", async () => {
    const { nativeDb, executor } = openTestDb();
    try {
      await runMigrations(executor, undefined, () => T1);
      const repo = createRepository(executor, () => T1);

      await createHouseholdLocal(
        repo,
        { house_name: "Safe House", building_number: "3", village_or_ward: "Ward 2" },
        { makeId: () => uuid(1), now: () => T1 },
      );

      // 1) Network failure keeps data intact and Failed
      const sendFail = vi.fn(async () => {
        throw new Error("network_down");
      });
      await createSyncRunner(repo, sendFail, () => 1_000)();

      let summary = summarizeQueue(await repo.list());
      expect(summary).toMatchObject({
        queued: 0,
        failed: 1,
        synced: 0,
        lastSyncedAt: null,
        lastFailure: "network",
        retryableFailed: 1,
      });
      expect(await repo.getHousehold(uuid(1))).toMatchObject({ sync_state: "Failed", server_id: null });

      // 2) Unconfirmed server response (missing server_id) MUST NOT mark Synced
      await retryFailedEntries(repo);
      const sendUnconfirmed = vi.fn(async (items: SyncItem[]): Promise<SyncResult[]> =>
        items.map((item) => ({
          client_id: item.client_id,
          status: "created",
          server_id: null,
        })),
      );
      await createSyncRunner(repo, sendUnconfirmed, () => 2_000)();

      summary = summarizeQueue(await repo.list());
      expect(summary).toMatchObject({ failed: 1, synced: 0, lastSyncedAt: null });
      expect(await repo.getHousehold(uuid(1))).toMatchObject({ sync_state: "Failed", server_id: null });

      // 3) Retry with confirmed server_id marks Synced and records server timestamp
      await retryFailedEntries(repo);
      const sendConfirmed = vi.fn(async (items: SyncItem[]): Promise<SyncResult[]> =>
        items.map((item) => ({
          client_id: item.client_id,
          status: "created",
          server_id: uuid(901),
          server_received_at: T2,
        })),
      );
      await createSyncRunner(repo, sendConfirmed, () => 3_000)();

      summary = summarizeQueue(await repo.list());
      expect(summary).toMatchObject({
        queued: 0,
        failed: 0,
        synced: 1,
        lastSyncedAt: T2,
        lastFailure: null,
      });
      expect(await repo.getHousehold(uuid(1))).toMatchObject({ sync_state: "Synced", server_id: uuid(901) });
    } finally {
      nativeDb.close();
    }
  });
});
