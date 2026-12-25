import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import { PullRefresh } from "../ui/PullRefresh";
import { go } from "../lib/hashRoute";
import { fetchAllHouseholds, type HouseholdSummary } from "./householdApi";
import { matchesHouseholdSearch } from "./search";

export default function HouseholdsPage() {
  const { t } = useTranslation();
  const [items, setItems] = useState<HouseholdSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const rows = await fetchAllHouseholds();
      setItems(rows);
    } catch (caught) {
      setError(caught);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = (items ?? []).filter((household) => matchesHouseholdSearch(household, query));

  return (
    <div className="flex min-h-0 flex-col">
      <h1 className="text-3xl font-bold">{t("households")}</h1>
      <button
        type="button"
        className="mt-5 min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
        onClick={() => go({ name: "household-new" })}
      >
        {t("addHousehold")}
      </button>
      <label htmlFor="household-search" className="mt-5 block text-lg font-medium">
        {t("searchHouseholds")}
      </label>
      <input
        id="household-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="mt-2 min-h-12 w-full rounded-md border border-slate-300 bg-white px-3 text-lg"
      />
      <button
        type="button"
        className="mt-3 min-h-16 w-full rounded-md border border-teal-800 text-lg font-semibold text-teal-800"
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
        <p role="status" className="mt-6 text-lg">
          {t("loadingHouseholds")}
        </p>
      ) : null}
      {items !== null && items.length === 0 && error === null ? (
        <p className="mt-6 text-lg text-slate-700">{t("emptyHouseholds")}</p>
      ) : null}
      {items !== null && items.length > 0 && visible.length === 0 ? (
        <p className="mt-6 text-lg text-slate-700">{t("noSearchResults")}</p>
      ) : null}
      <PullRefresh onRefresh={load}>
        <ul className="mt-4 space-y-3">
          {visible.map((household) => (
            <li key={household.id}>
              <button
                type="button"
                className="min-h-16 w-full rounded-md border border-slate-300 bg-white px-4 py-3 text-left text-lg"
                onClick={() => go({ name: "household", householdId: household.id })}
              >
                <span className="block font-semibold">{household.house_name}</span>
                <span className="block text-slate-700">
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
