import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildHouseholdRows,
  distinctVillages,
  fetchAllHospitalVisits,
  fetchAllHouseholds,
  filterHouseholds,
  type HouseholdRow,
  type HouseholdStatusFilter,
} from "./hospitalApi";

const STATUS_LABELS: Record<HouseholdRow["latest_review_status"], string> = {
  pending: "Pending",
  reviewed: "Reviewed",
  needs_follow_up: "Needs follow-up",
  no_visits: "No visits",
};

const STATUS_STYLES: Record<HouseholdRow["latest_review_status"], string> = {
  pending: "bg-amber-100 text-amber-900",
  reviewed: "bg-teal-100 text-teal-900",
  needs_follow_up: "bg-rose-100 text-rose-900",
  no_visits: "bg-slate-100 text-slate-700",
};

export default function HouseholdsPage({
  initialStatus = "all",
  onSelectHousehold,
}: {
  initialStatus?: HouseholdStatusFilter;
  onSelectHousehold?: (householdId: string) => void;
}) {
  const [rows, setRows] = useState<HouseholdRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState("");
  const [village, setVillage] = useState("");
  const [status, setStatus] = useState<HouseholdStatusFilter>(initialStatus);

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const [households, visits] = await Promise.all([
        fetchAllHouseholds(),
        fetchAllHospitalVisits(),
      ]);
      setRows(buildHouseholdRows(households, visits));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const villages = useMemo(() => distinctVillages(rows), [rows]);
  const filtered = useMemo(
    () => filterHouseholds(rows, { search, village, status }),
    [rows, search, village, status],
  );

  return (
    <section aria-labelledby="households-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="households-heading" className="text-2xl font-bold text-slate-900">
            Households
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Search and filter facility households by village and latest review status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="block text-sm font-medium text-slate-700">Search households</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="House name, building, or village"
            className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
          />
        </label>

        <label className="block">
          <span className="block text-sm font-medium text-slate-700">Village or ward</span>
          <select
            value={village}
            onChange={(e) => setVillage(e.target.value)}
            className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">All villages</option>
            {villages.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-sm font-medium text-slate-700">Review status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as HouseholdStatusFilter)}
            className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="reviewed">Reviewed</option>
            <option value="needs_follow_up">Needs follow-up</option>
            <option value="no_visits">No visits</option>
          </select>
        </label>
      </div>

      {loading ? (
        <p role="status" className="mt-6 text-base text-slate-600">Loading households…</p>
      ) : null}

      {error ? (
        <div role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load households. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        filtered.length === 0 ? (
          <p className="mt-6 rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-600">
            {rows.length === 0 ? "No households found for this facility." : "No households match your filters."}
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                  <th className="px-4 py-3">House name</th>
                  <th className="px-4 py-3">Building</th>
                  <th className="px-4 py-3">Village / ward</th>
                  <th className="px-4 py-3">Latest status</th>
                  <th className="px-4 py-3">Last visit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {onSelectHousehold ? (
                        <button
                          type="button"
                          onClick={() => onSelectHousehold(row.id)}
                          className="text-left font-semibold text-teal-800 hover:underline"
                        >
                          {row.house_name}
                        </button>
                      ) : (
                        row.house_name
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{row.building_number}</td>
                    <td className="px-4 py-3 text-slate-700">{row.village_or_ward}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[row.latest_review_status]}`}>
                        {STATUS_LABELS[row.latest_review_status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {row.last_visited_at ? row.last_visited_at.slice(0, 10) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </section>
  );
}
