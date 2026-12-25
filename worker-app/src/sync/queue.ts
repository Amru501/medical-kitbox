import type { components } from "../api/schema";

type Schemas = components["schemas"];
export type SyncItem = Schemas["SyncBatch"]["items"][number];
export type SyncResult = Schemas["SyncBatchResult"]["results"][number];
export type QueueState = "Draft" | "Queued" | "Syncing" | "Synced" | "Failed" | "Needs review";
export type Failure = "network" | "server" | "parent_pending" | "rejected" | "conflict";

// Persistence must be supplied by a durable local repository before this is used for real data.
export type QueueEntry = {
  item: SyncItem;
  state: QueueState;
  attempts: number;
  serverId?: string;
  receivedAt?: string;
  retryAt?: number;
  failure?: Failure;
};
export interface QueueRepository {
  list(): Promise<QueueEntry[]>;
  /** Write the supplied entries together in one local transaction. */
  put(entries: QueueEntry[]): Promise<void>;
}

type Parent = { id: string; kind: SyncItem["kind"] };
export function parents(item: SyncItem): Parent[] {
  switch (item.kind) {
    case "household": return [];
    case "person": return [{ id: item.household_client_id, kind: "household" }];
    case "visit": return [
      { id: item.data.household_client_id, kind: "household" },
      ...[...(item.data.people_present_client_ids ?? []), ...(item.data.events ?? []).map(e => e.person_client_id)]
        .map(id => ({ id, kind: "person" as const })),
    ];
    case "encounter": return [
      { id: item.data.visit_client_id, kind: "visit" },
      { id: item.data.person_client_id, kind: "person" },
    ];
    case "observation": return [{ id: item.data.encounter_client_id, kind: "encounter" }];
  }
}

export const MAX_ITEMS = 100;
export const MAX_BYTES = 1_048_576;
export function planBatch(entries: QueueEntry[], now: number): QueueEntry[] {
  const byId = new Map(entries.map(e => [e.item.client_id, e]));
  if (byId.size !== entries.length) throw new Error("duplicate_client_id");
  const selected = new Set<string>();
  const batch: QueueEntry[] = [];
  const candidates = entries.filter(e => e.state === "Queued" ||
    (e.state === "Failed" && e.retryAt !== undefined && e.retryAt <= now));
  const encoder = new TextEncoder();
  let bytes = encoder.encode('{"items":[]}').length;
  let progress = true;
  while (progress && batch.length < MAX_ITEMS) {
    progress = false;
    for (const entry of candidates) {
      const id = entry.item.client_id;
      if (selected.has(id)) continue;
      if (!parents(entry.item).every(p => {
        const parent = byId.get(p.id);
        return parent?.item.kind === p.kind && (parent.state === "Synced" || selected.has(p.id));
      })) continue;
      const size = encoder.encode(JSON.stringify(entry.item)).length + (batch.length ? 1 : 0);
      if (bytes + size > MAX_BYTES) continue;
      batch.push(entry);
      selected.add(id);
      bytes += size;
      progress = true;
      if (batch.length === MAX_ITEMS) break;
    }
  }
  return batch;
}

export function retryEntry(entry: QueueEntry, failure: Failure, now: number): QueueEntry {
  const delay = Math.min(300_000, 5_000 * 2 ** Math.min(entry.attempts - 1, 6));
  return { ...entry, state: "Failed", failure, retryAt: now + Math.max(5_000, delay) };
}

export function applyResult(entry: QueueEntry, result: SyncResult | undefined, now: number): QueueEntry {
  if (!result) return retryEntry(entry, "server", now);
  if ((result.status === "created" || result.status === "duplicate") && result.server_id) {
    return { ...entry, state: "Synced", serverId: result.server_id,
      receivedAt: result.server_received_at ?? undefined, failure: undefined, retryAt: undefined };
  }
  if (result.status === "conflict") {
    return { ...entry, state: "Needs review", failure: "conflict", retryAt: undefined };
  }
  if (result.reason === "parent_not_synced") return retryEntry(entry, "parent_pending", now);
  if (result.reason === "item_processing_failed") return retryEntry(entry, "server", now);
  if (result.status === "rejected") return { ...entry, state: "Failed", failure: "rejected", retryAt: undefined };
  return retryEntry(entry, "server", now);
}

/** Serialize runs through one coordinator. A lost response is retried with the same IDs. */
export function createSyncRunner(
  repository: QueueRepository,
  send: (items: SyncItem[]) => Promise<SyncResult[]>,
  clock: () => number = Date.now,
) {
  let running: Promise<void> | undefined;
  async function runBatch(): Promise<boolean> {
    const batch = planBatch(await repository.list(), clock());
    if (!batch.length) return false;
    const sending = batch.map(e => ({ ...e, state: "Syncing" as const, attempts: e.attempts + 1 }));
    await repository.put(sending);
    let results: SyncResult[];
    try {
      results = await send(sending.map(e => e.item));
    } catch {
      await repository.put(sending.map(e => retryEntry(e, "network", clock())));
      return true;
    }
    const byId = new Map<string, SyncResult>();
    const repeated = new Set<string>();
    for (const result of results) {
      if (byId.has(result.client_id)) repeated.add(result.client_id);
      byId.set(result.client_id, result);
    }
    await repository.put(sending.map(e => applyResult(e,
      repeated.has(e.item.client_id) ? undefined : byId.get(e.item.client_id), clock())));
    return true;
  }
  async function run(): Promise<void> {
    while (await runBatch()) { /* Continue until no eligible items remain. */ }
  }
  return function syncNow(): Promise<void> {
    if (!running) running = run().finally(() => { running = undefined; });
    return running;
  };
}

/** Recover interrupted sends without changing their client IDs. */
export async function recoverInterrupted(repository: QueueRepository): Promise<void> {
  const interrupted = (await repository.list()).filter(e => e.state === "Syncing");
  if (interrupted.length) await repository.put(interrupted.map(e => ({ ...e, state: "Queued", retryAt: undefined })));
}
