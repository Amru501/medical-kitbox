import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppLock } from "../lock/AppLockContext";
import { ErrorBanner } from "../ui/ErrorBanner";
import { PullRefresh } from "../ui/PullRefresh";
import { SyncStatusBadge } from "../ui/SyncStatusBadge";
import { go } from "../lib/hashRoute";
import { fetchAllHouseholds, type HouseholdSummary } from "./householdApi";
import {
  cacheServerHouseholds,
  listLocalHouseholds,
  type LocalHouseholdSummary,
} from "./localHouseholds";
import { matchesHouseholdSearch } from "./search";

type HouseholdListItem = HouseholdSummary | LocalHouseholdSummary;

export default function HouseholdsPage() {
  const { t } = useTranslation();
  const appLock = useAppLock();
  const repo = appLock?.repository ?? null;
  const syncNow = appLock?.syncNow;
  const [items, setItems] = useState<HouseholdListItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState("");

  const loadFromDb = useCallback(async () => {
    if (!repo) return;
    setItems(await listLocalHouseholds(repo));
  }, [repo]);

  const load = useCallback(async () => {
    setError(null);
    if (!repo) {
      try {
        setItems(await fetchAllHouseholds());
      } catch (caught) {
        setError(caught);
      }
      return;
    }

    try {
      await loadFromDb();
    } catch (caught) {
      setError(caught);
      return;
    }

    // Best-effort sync and cache refresh; local DB remains the source of truth.
    try {
      if (syncNow) await syncNow();
      const remote = await fetchAllHouseholds();
      await cacheServerHouseholds(repo, remote);
      await loadFromDb();
    } catch {
      // Offline or unreachable: keep showing locally stored households.
    }
  }, [repo, syncNow, loadFromDb]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = (items ?? []).filter((household) => matchesHouseholdSearch(household, query));

  return (
    <div className="flex min-h-0 flex-col">
      <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("households")}</h1>
      <button
        type="button"
        className="mt-5 min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626]"
        onClick={() => go({ name: "household-new" })}
      >
        {t("addHousehold")}
      </button>
      <label htmlFor="household-search" className="mt-6 block text-sm font-medium text-[#666562]">
        {t("searchHouseholds")}
      </label>
      <input
        id="household-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg text-[#0a0a0a]"
      />
      <button
        type="button"
        className="mt-3 min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        onClick={() => {
          void load();
        }}
      >
        {t("refresh")}
      </button>
      {error ? (
        <div className="mt-4">
          <ErrorBanner
            error={error}
            onRetry={() => {
              void load();
            }}
          />
        </div>
      ) : null}
      {items === null && error === null ? (
        <p role="status" className="mt-6 text-lg text-[#666562]">
          {t("loadingHouseholds")}
        </p>
      ) : null}
      {items !== null && items.length === 0 && error === null ? (
        <p className="mt-6 rounded-2xl border border-[#e6e4df] bg-white p-6 text-lg text-[#666562]">
          {t("emptyHouseholds")}
        </p>
      ) : null}
      {items !== null && items.length > 0 && visible.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-[#e6e4df] bg-white p-6 text-lg text-[#666562]">
          {t("noSearchResults")}
        </p>
      ) : null}
      <PullRefresh onRefresh={load}>
        <ul className="mt-5 space-y-3">
          {visible.map((household) => (
            <li key={household.id}>
              <button
                type="button"
                className="min-h-16 w-full rounded-2xl border border-[#e6e4df] bg-white px-5 py-4 text-left text-lg transition hover:border-[#c8c5be] hover:bg-[#fdfcfa]"
                onClick={() => go({ name: "household", householdId: household.id })}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold tracking-tight text-[#0a0a0a]">{household.house_name}</span>
                  {"sync_state" in household ? (
                    <SyncStatusBadge state={household.sync_state} />
                  ) : null}
                </span>
                <span className="mt-0.5 block text-base text-[#666562]">
                  {household.building_number} · {household.village_or_ward}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PullRefresh>
    </div>
  );
}
