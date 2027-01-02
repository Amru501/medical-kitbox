import type { Failure, QueueEntry, QueueRepository } from "./queue";

export type SyncCounts = {
  queued: number;
  syncing: number;
  failed: number;
  needsReview: number;
  synced: number;
  lastSyncedAt: string | null;
  lastFailure: Failure | null;
  retryableFailed: number;
};

/**
 * Summarize sync queue state without exposing any patient data or payloads.
 * lastSyncedAt only reflects server-confirmed receivedAt timestamps.
 */
export function summarizeQueue(entries: QueueEntry[]): SyncCounts {
  let queued = 0;
  let syncing = 0;
  let failed = 0;
  let needsReview = 0;
  let synced = 0;
  let retryableFailed = 0;
  let lastSyncedAt: string | null = null;
  let lastFailure: Failure | null = null;

  for (const entry of entries) {
    switch (entry.state) {
      case "Queued":
        queued += 1;
        break;
      case "Syncing":
        syncing += 1;
        break;
      case "Failed":
        failed += 1;
        if (entry.failure !== "rejected") retryableFailed += 1;
        if (entry.failure && !lastFailure) lastFailure = entry.failure;
        break;
      case "Needs review":
        needsReview += 1;
        if (!lastFailure) lastFailure = "conflict";
        break;
      case "Synced":
        synced += 1;
        if (entry.receivedAt && (!lastSyncedAt || entry.receivedAt > lastSyncedAt)) {
          lastSyncedAt = entry.receivedAt;
        }
        break;
      default:
        break;
    }
  }

  return {
    queued,
    syncing,
    failed,
    needsReview,
    synced,
    lastSyncedAt,
    lastFailure,
    retryableFailed,
  };
}

/**
 * Return the i18n key for a plain-language failure explanation.
 */
export function failureMessageKey(failure: Failure | null): string {
  switch (failure) {
    case "network":
      return "sync.failure.network";
    case "server":
      return "sync.failure.server";
    case "parent_pending":
      return "sync.failure.parent_pending";
    case "rejected":
      return "sync.failure.rejected";
    case "conflict":
      return "sync.failure.conflict";
    default:
      return "sync.failure.generic";
  }
}

/**
 * Re-queue retryable Failed entries so a manual retry sends them immediately
 * with their original client IDs. Never deletes unsynced entries.
 */
export async function retryFailedEntries(repository: QueueRepository): Promise<number> {
  const entries = await repository.list();
  const toRetry = entries.filter(
    (entry) => entry.state === "Failed" && entry.failure !== "rejected",
  );
  if (toRetry.length === 0) return 0;
  await repository.put(
    toRetry.map((entry) => ({
      ...entry,
      state: "Queued" as const,
      retryAt: undefined,
    })),
  );
  return toRetry.length;
}
