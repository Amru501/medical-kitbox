import { describe, expect, it, vi } from "vitest";
import type { QueueEntry, SyncItem } from "../sync/queue";
import { countUnsyncedEntries, wipeLocalData } from "./wipe";

const makeItem = (n: number): SyncItem => ({
  client_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  client_timestamp: "2026-01-01T00:00:00Z",
  operation: "create",
  kind: "household",
  data: { house_name: "Example", building_number: "1", village_or_ward: "Ward 0" },
});

describe("wipe helpers", () => {
  it("counts all non-Synced queue entries", async () => {
    const entries: QueueEntry[] = [
      { item: makeItem(1), state: "Synced", attempts: 1, serverId: "s1" },
      { item: makeItem(2), state: "Queued", attempts: 0 },
      { item: makeItem(3), state: "Failed", attempts: 2 },
      { item: makeItem(4), state: "Needs review", attempts: 1 },
      { item: makeItem(5), state: "Draft", attempts: 0 },
      { item: makeItem(6), state: "Syncing", attempts: 1 },
    ];
    expect(await countUnsyncedEntries({ list: async () => entries })).toBe(5);
  });

  it("runs all wipe steps even if closing or deleting the DB fails", async () => {
    const order: string[] = [];
    await wipeLocalData(
      async () => { order.push("logout"); },
      {
        closeDatabase: vi.fn(async () => { order.push("close"); throw new Error("close_err"); }),
        deleteDatabase: vi.fn(async () => { order.push("delete"); throw new Error("del_err"); }),
        clearPluginSecret: vi.fn(async () => { order.push("clearSecret"); }),
        removeSecureKeys: vi.fn(async () => { order.push("removeKeys"); }),
      },
    );
    expect(order).toEqual(["delete", "close", "clearSecret", "removeKeys", "logout"]);
  });
});
