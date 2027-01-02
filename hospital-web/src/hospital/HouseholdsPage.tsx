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
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  reviewed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  needs_follow_up: "bg-rose-50 text-rose-800 border-rose-200",
  no_visits: "bg-[#f2f1ed] text-[#666562] border-[#e6e4df]",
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="households-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Households
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Search and filter facility households by village and latest review status.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="block text-xs font-medium text-[#666562]">Search households</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="House name, building, or village"
            className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm text-[#0a0a0a] placeholder:text-[#9a9893]"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-[#666562]">Village or ward</span>
          <select
            value={village}
            onChange={(e) => setVillage(e.target.value)}
            className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm text-[#0a0a0a]"
          >
            <option value="">All villages</option>
            {villages.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-[#666562]">Review status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as HouseholdStatusFilter)}
            className="mt-1.5 min-h-10 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-sm text-[#0a0a0a]"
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
        <p role="status" className="mt-8 text-base text-[#666562]">Loading households…</p>
      ) : null}

      {error ? (
        <div role="alert" className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load households. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        filtered.length === 0 ? (
          <p className="mt-8 rounded-2xl border border-[#e6e4df] bg-white p-8 text-sm text-[#666562]">
            {rows.length === 0 ? "No households found for this facility." : "No households match your filters."}
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
                  <th className="px-5 py-3.5">House name</th>
                  <th className="px-5 py-3.5">Building</th>
                  <th className="px-5 py-3.5">Village / ward</th>
                  <th className="px-5 py-3.5">Latest status</th>
                  <th className="px-5 py-3.5">Last visit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede8]">
                {filtered.map((row) => (
                  <tr key={row.id} className="transition hover:bg-[#faf9f6]">
                    <td className="px-5 py-4 font-medium text-[#0a0a0a]">
                      {onSelectHousehold ? (
                        <button
                          type="button"
                          onClick={() => onSelectHousehold(row.id)}
                          className="text-left font-medium text-[#0a0a0a] underline decoration-[#d6d4ce] underline-offset-4 hover:decoration-[#0a0a0a]"
                        >
                          {row.house_name}
                        </button>
                      ) : (
                        row.house_name
                      )}
                    </td>
                    <td className="px-5 py-4 text-[#666562]">{row.building_number}</td>
                    <td className="px-5 py-4 text-[#666562]">{row.village_or_ward}</td>
                    <td className="px-5 py-4">
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[row.latest_review_status]}`}>
                        {STATUS_LABELS[row.latest_review_status]}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-[#666562] tabular-nums">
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
