import type { LocalRepository } from "../db/repository";
import { createSyncRunner, recoverInterrupted, type SyncItem, type SyncResult } from "./queue";
import { scheduleSync } from "./schedule";
import { sendSyncBatch } from "./transport";

/**
 * Bind the existing sync queue coordinator and scheduler to the persistent
 * local repository without duplicating database logic or altering queue.ts.
 */
export async function startPersistentSync(
  repository: LocalRepository,
  onFailure: () => void,
  send: (items: SyncItem[]) => Promise<SyncResult[]> = sendSyncBatch,
  clock: () => number = Date.now,
) {
  await recoverInterrupted(repository);
  const syncNow = createSyncRunner(repository, send, clock);
  const stop = scheduleSync(syncNow, onFailure);
  return { syncNow, stop };
}
