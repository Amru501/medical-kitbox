import { describe, expect, it, vi } from "vitest";
import { createSyncRunner, planBatch, recoverInterrupted, type QueueEntry, type QueueRepository, type SyncItem } from "./queue";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = (n: number) => ({ client_id: id(n), client_timestamp: "2025-01-01T00:00:00Z", operation: "create" as const });
const household: SyncItem = { ...base(1), kind: "household", data: {
  house_name: "Example", building_number: "1", village_or_ward: "Example ward",
} };
const person: SyncItem = { ...base(2), kind: "person", household_client_id: id(1), data: {
  full_name: "Example person", date_of_birth: "2000-01-01", sex: "unspecified",
  relationship_to_head: "self", blood_group: "unknown",
} };
const visit: SyncItem = { ...base(3), kind: "visit", data: {
  household_client_id: id(1), visited_at: "2025-01-01T00:00:00Z", people_present_client_ids: [id(2)],
} };
const encounter: SyncItem = { ...base(4), kind: "encounter", data: {
  visit_client_id: id(3), person_client_id: id(2), referral_flag: false,
} };
const observation: SyncItem = { ...base(5), kind: "observation", data: {
  encounter_client_id: id(4), observation: { type: "pulse", value: 70, unit: "test-unit",
    measured_at: "2025-01-01T00:00:00Z", source: "manual", client_id: id(5) },
} };
const entry = (item: SyncItem): QueueEntry => ({ item, state: "Queued", attempts: 0 });
function repository(initial: QueueEntry[]): QueueRepository {
  const entries = new Map(initial.map(e => [e.item.client_id, e]));
  return {
    list: async () => [...entries.values()],
    put: async values => { for (const value of values) entries.set(value.item.client_id, value); },
  };
}

describe("sync queue", () => {
  it("orders parents first and blocks unknown parents", () => {
    const entries = [observation, encounter, visit, person, household].map(entry);
    expect(planBatch(entries, 0).map(e => e.item.kind)).toEqual(["household", "person", "visit", "encounter", "observation"]);
    expect(planBatch(entries.slice(0, 4), 0)).toEqual([]);
  });

  it("does not resend confirmed items on repeated runs", async () => {
    const store = repository([entry(household), entry(person)]);
    const send = vi.fn(async (items: SyncItem[]) => items.map(i => ({
      client_id: i.client_id, status: "created" as const, server_id: i.client_id,
    })));
    const sync = createSyncRunner(store, send);
    await sync();
    await sync();
    expect(send).toHaveBeenCalledTimes(1);
    expect((await store.list()).every(e => e.state === "Synced")).toBe(true);
  });

  it("retries a lost response with the same ID and accepts a duplicate", async () => {
    let now = 0;
    const store = repository([entry(household)]);
    const send = vi.fn().mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce([{ client_id: id(1), status: "duplicate", server_id: id(9) }]);
    const sync = createSyncRunner(store, send, () => now);
    await sync();
    expect((await store.list())[0]).toMatchObject({ state: "Failed", retryAt: 5000 });
    await sync();
    expect(send).toHaveBeenCalledTimes(1);
    now = 5000;
    await sync();
    expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
    expect((await store.list())[0]).toMatchObject({ state: "Synced", serverId: id(9) });
  });

  it("keeps conflicts and rejected entries without overwriting them", async () => {
    const store = repository([entry(household), entry(person)]);
    const sync = createSyncRunner(store, async () => [
      { client_id: id(1), status: "conflict" },
      { client_id: id(2), status: "rejected", reason: "parent_not_synced" },
    ], () => 0);
    await sync();
    const entries = await store.list();
    expect(entries[0]).toMatchObject({ state: "Needs review", item: household });
    expect(entries[1]).toMatchObject({ state: "Failed", failure: "parent_pending" });
    expect(planBatch(entries, 10000)).toEqual([]);
  });

  it("recovers an interrupted send without changing its ID", async () => {
    const store = repository([{ ...entry(household), state: "Syncing" }]);
    await recoverInterrupted(store);
    expect((await store.list())[0]).toMatchObject({ state: "Queued", item: household });
  });
});
