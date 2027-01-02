import type { LocalRepository } from "../db/repository";
import {
  fetchAllHouseholds,
  fetchPersonVisits,
  getHousehold,
  type HouseholdDetail,
  type HouseholdSummary,
  type PersonVisitItem,
} from "../households/householdApi";
import { cacheServerHouseholdDetail, cacheServerHouseholds } from "../households/localHouseholds";

export const VISIT_RETENTION_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type PullFetcher = {
  fetchAllHouseholds: () => Promise<HouseholdSummary[]>;
  getHousehold: (householdId: string) => Promise<HouseholdDetail>;
  fetchPersonVisits: (personId: string) => Promise<PersonVisitItem[]>;
};

export type PullResult = {
  householdsDownloaded: number;
  visitsCached: number;
  visitsPurged: number;
  unassignedRemoved: number;
};

const defaultFetcher: PullFetcher = {
  fetchAllHouseholds,
  getHousehold,
  fetchPersonVisits,
};

export function cutoffIsoDaysAgo(nowMs: number, days: number = VISIT_RETENTION_DAYS): string {
  return new Date(nowMs - days * MS_PER_DAY).toISOString();
}

/**
 * Download assigned households, members, and visits from the last 30 days.
 * Never overwrites local unsynced or conflicted (Needs review) records.
 * After downloading, removes unassigned households once all their queued items are Synced,
 * and purges synced visits older than 30 days (never unsynced ones).
 */
export async function pullAssignedData(
  repo: LocalRepository,
  fetcher: PullFetcher = defaultFetcher,
  options: { nowMs?: () => number; retentionDays?: number } = {},
): Promise<PullResult> {
  const nowMs = (options.nowMs ?? Date.now)();
  const cutoffIso = cutoffIsoDaysAgo(nowMs, options.retentionDays ?? VISIT_RETENTION_DAYS);

  const households = await fetcher.fetchAllHouseholds();
  await cacheServerHouseholds(repo, households);

  const assignedServerIds = new Set(households.map((h) => h.id));
  const seenVisitServerIds = new Set<string>();
  let visitsCached = 0;

  for (const summary of households) {
    const detail = await fetcher.getHousehold(summary.id);
    await cacheServerHouseholdDetail(repo, detail);

    const localHousehold = (await repo.listHouseholds()).find(
      (h) => h.server_id === detail.id || h.id === detail.id,
    );
    if (!localHousehold) continue;

    const existingVisits = await repo.listVisitsByHousehold(localHousehold.id);
    const visitsByServerId = new Map(
      existingVisits.filter((v) => v.server_id).map((v) => [v.server_id!, v]),
    );
    const visitsById = new Map(existingVisits.map((v) => [v.id, v]));

    for (const person of detail.people) {
      const items = await fetcher.fetchPersonVisits(person.id);
      for (const { visit } of items) {
        if (visit.visited_at < cutoffIso) continue;
        if (seenVisitServerIds.has(visit.id)) continue;
        seenVisitServerIds.add(visit.id);

        const match = visitsByServerId.get(visit.id) ?? visitsById.get(visit.id);
        if (match && match.sync_state !== "Synced") {
          // Never overwrite Queued, Syncing, Failed, or Needs review visits.
          continue;
        }

        await repo.upsertVisit({
          id: match?.id ?? visit.id,
          server_id: visit.id,
          household_id: localHousehold.id,
          worker_id: visit.worker_id,
          facility_id: visit.facility_id,
          visited_at: visit.visited_at,
          notes: visit.notes ?? null,
          sync_state: "Synced",
          created_at: match?.created_at ?? visit.visited_at,
          updated_at: visit.visited_at,
        });
        visitsCached += 1;
      }
    }
  }

  const unassignedRemoved = await removeUnassignedSyncedHouseholds(repo, assignedServerIds);
  const visitsPurged = repo.purgeOldSyncedVisits
    ? await repo.purgeOldSyncedVisits(cutoffIso)
    : 0;

  return {
    householdsDownloaded: households.length,
    visitsCached,
    visitsPurged,
    unassignedRemoved,
  };
}

/**
 * Remove local households that are no longer assigned on the server,
 * ONLY when they and all their queued/child records are Synced.
 */
export async function removeUnassignedSyncedHouseholds(
  repo: LocalRepository,
  assignedServerIds: Set<string>,
): Promise<number> {
  if (!repo.deleteSyncedHouseholdCache) return 0;

  const queue = await repo.list();
  const households = await repo.listHouseholds();
  let removed = 0;

  for (const household of households) {
    // Never remove a brand-new local household that has not synced yet.
    if (!household.server_id) continue;
    if (assignedServerIds.has(household.server_id)) continue;
    if (household.sync_state !== "Synced") continue;

    // Also guard against any unsynced queue item referencing this household.
    const hasUnsyncedQueueItem = queue.some((entry) => {
      if (entry.state === "Synced") return false;
      const item = entry.item;
      if (item.kind === "household") {
        return item.client_id === household.id || item.target_id === household.server_id;
      }
      if (item.kind === "person") {
        return item.household_client_id === household.id;
      }
      if (item.kind === "visit") {
        return item.data.household_client_id === household.id;
      }
      return false;
    });
    if (hasUnsyncedQueueItem) continue;

    if (await repo.deleteSyncedHouseholdCache(household.id)) {
      removed += 1;
    }
  }

  return removed;
}
