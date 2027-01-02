import type { LocalRepository } from "../db/repository";
import { pullAssignedData } from "./pull";
import { createSyncRunner, recoverInterrupted, type SyncItem, type SyncResult } from "./queue";
import { scheduleSync } from "./schedule";
import { sendSyncBatch } from "./transport";

/**
 * Bind the existing sync queue coordinator and scheduler to the persistent
 * local repository without duplicating database logic or altering queue.ts.
 * After confirmed syncs (while online), refreshes assigned data, purges
 * synced visits older than 30 days, and removes unassigned synced households.
 */
export async function startPersistentSync(
  repository: LocalRepository,
  onFailure: () => void,
  send: (items: SyncItem[]) => Promise<SyncResult[]> = sendSyncBatch,
  clock: () => number = Date.now,
) {
  await recoverInterrupted(repository);
  const runQueue = createSyncRunner(repository, send, clock);
  const syncAndPull = async (): Promise<void> => {
    await runQueue();
    if (typeof navigator === "undefined" || navigator.onLine) {
      await pullAssignedData(repository).catch(() => undefined);
    }
  };
  const stop = scheduleSync(syncAndPull, onFailure);
  return { syncNow: syncAndPull, stop };
}
