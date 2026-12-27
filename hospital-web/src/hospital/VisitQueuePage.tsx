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
  pending: "bg-amber-100 text-amber-900",
  reviewed: "bg-teal-100 text-teal-900",
  needs_follow_up: "bg-rose-100 text-rose-900",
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="visit-queue-heading" className="text-2xl font-bold text-slate-900">
            Visit review queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Open a visit to mark it reviewed, add advice, set a follow-up date, flag a referral, or amend readings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(filter); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <div role="tablist" aria-label="Review status filter" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`rounded-md px-3.5 py-2 text-sm font-semibold ${
              filter === tab.id
                ? "bg-teal-800 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? <p role="status" className="text-base text-slate-600">Loading visits…</p> : null}

      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load visits. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        visits.length === 0 ? (
          <p className="rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-600">
            {filter === "pending"
              ? "No visits waiting for review."
              : "No visits match this status."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                  <th className="px-4 py-3">Visited</th>
                  <th className="px-4 py-3">Household</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Follow-up</th>
                  <th className="px-4 py-3">Referral</th>
                  <th className="px-4 py-3"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visits.map((visit) => (
                  <tr key={visit.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-900">{formatDateTimeUtc(visit.visited_at)}</td>
                    <td className="px-4 py-3 text-slate-800">
                      {householdNames[visit.household_id] ?? visit.household_id}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[visit.review_status]}`}>
                        {STATUS_LABELS[visit.review_status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{visit.review_follow_up_date ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{visit.review_referral_flag ? "Yes" : "No"}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectVisit(visit.id)}
                        className="font-semibold text-teal-800 hover:underline"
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
