import { useCallback, useEffect, useState } from "react";
import {
  fetchAllHouseholds,
  fetchVisitsByStatus,
  formatDateTimeUtc,
  type HospitalVisitItem,
  type ReviewStatus,
} from "./hospitalApi";

type QueueFilter = ReviewStatus | "all";

const TABS: { id: QueueFilter; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "needs_follow_up", label: "Needs follow-up" },
  { id: "reviewed", label: "Reviewed" },
  { id: "all", label: "All" },
];

const STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "Pending",
  reviewed: "Reviewed",
  needs_follow_up: "Needs follow-up",
};

const STATUS_STYLES: Record<ReviewStatus, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  reviewed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  needs_follow_up: "bg-rose-50 text-rose-800 border-rose-200",
};

export default function VisitQueuePage({
  onSelectVisit,
}: {
  onSelectVisit: (visitId: string) => void;
}) {
  const [filter, setFilter] = useState<QueueFilter>("pending");
  const [visits, setVisits] = useState<HospitalVisitItem[]>([]);
  const [householdNames, setHouseholdNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (selected: QueueFilter) => {
    setLoading(true);
    setError(false);
    try {
      const [visitRows, households] = await Promise.all([
        fetchVisitsByStatus(selected === "all" ? undefined : selected),
        fetchAllHouseholds(),
      ]);
      const nameMap: Record<string, string> = {};
      for (const h of households) {
        nameMap[h.id] = `${h.house_name} (${h.village_or_ward})`;
      }
      setHouseholdNames(nameMap);
      setVisits(visitRows);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [load, filter]);

  return (
    <section aria-labelledby="visit-queue-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="visit-queue-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Visit review queue
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Open a visit to mark it reviewed, add advice, set a follow-up date, flag a referral, or amend readings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(filter); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      <div role="tablist" aria-label="Review status filter" className="inline-flex flex-wrap gap-1 rounded-full bg-[#f2f1ed] p-1">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
              filter === tab.id
                ? "bg-white text-[#0a0a0a] shadow-xs"
                : "text-[#666562] hover:text-[#0a0a0a]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? <p role="status" className="text-base text-[#666562]">Loading visits…</p> : null}

      {error ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load visits. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        visits.length === 0 ? (
          <p className="rounded-2xl border border-[#e6e4df] bg-white p-8 text-sm text-[#666562]">
            {filter === "pending"
              ? "No visits waiting for review."
              : "No visits match this status."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
                  <th className="px-5 py-3.5">Visited</th>
                  <th className="px-5 py-3.5">Household</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Follow-up</th>
                  <th className="px-5 py-3.5">Referral</th>
                  <th className="px-5 py-3.5"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efede8]">
                {visits.map((visit) => (
                  <tr key={visit.id} className="transition hover:bg-[#faf9f6]">
                    <td className="px-5 py-4 text-[#0a0a0a] tabular-nums">{formatDateTimeUtc(visit.visited_at)}</td>
                    <td className="px-5 py-4 font-medium text-[#0a0a0a]">
                      {householdNames[visit.household_id] ?? visit.household_id}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[visit.review_status]}`}>
                        {STATUS_LABELS[visit.review_status]}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-[#666562]">{visit.review_follow_up_date ?? "—"}</td>
                    <td className="px-5 py-4 text-[#666562]">{visit.review_referral_flag ? "Yes" : "No"}</td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectVisit(visit.id)}
                        className="rounded-full border border-[#d6d4ce] bg-white px-4 py-1.5 text-xs font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
                      >
                        Open review
                      </button>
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
