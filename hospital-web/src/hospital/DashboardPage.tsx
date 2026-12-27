import { useCallback, useEffect, useState } from "react";
import { fetchDashboardCounts, type DashboardCounts, type HouseholdStatusFilter } from "./hospitalApi";

export default function DashboardPage({
  onOpenHouseholds,
}: {
  onOpenHouseholds: (statusFilter: HouseholdStatusFilter) => void;
}) {
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setCounts(await fetchDashboardCounts());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const total = counts ? counts.pending + counts.reviewed + counts.needs_follow_up : 0;

  return (
    <section aria-labelledby="dashboard-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="dashboard-heading" className="text-2xl font-bold text-slate-900">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Visit counts by review status for your facility.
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

      {loading ? (
        <p role="status" className="mt-6 text-base text-slate-600">Loading review counts…</p>
      ) : null}

      {error ? (
        <div role="alert" className="mt-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load dashboard counts. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error && counts ? (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Pending review"
            value={counts.pending}
            tone="amber"
            onClick={() => onOpenHouseholds("pending")}
          />
          <StatCard
            label="Reviewed"
            value={counts.reviewed}
            tone="teal"
            onClick={() => onOpenHouseholds("reviewed")}
          />
          <StatCard
            label="Needs follow-up"
            value={counts.needs_follow_up}
            tone="rose"
            onClick={() => onOpenHouseholds("needs_follow_up")}
          />
          <StatCard
            label="Total visits"
            value={total}
            tone="slate"
            onClick={() => onOpenHouseholds("all")}
          />
        </div>
      ) : null}
    </section>
  );
}

function StatCard({
  label,
  value,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  tone: "amber" | "teal" | "rose" | "slate";
  onClick: () => void;
}) {
  const accent =
    tone === "amber"
      ? "border-amber-200 bg-amber-50/50 text-amber-900"
      : tone === "teal"
        ? "border-teal-200 bg-teal-50/50 text-teal-900"
        : tone === "rose"
          ? "border-rose-200 bg-rose-50/50 text-rose-900"
          : "border-slate-200 bg-white text-slate-900";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border p-5 text-left shadow-xs transition hover:shadow-sm ${accent}`}
    >
      <span className="block text-sm font-medium">{label}</span>
      <span className="mt-2 block text-3xl font-bold tabular-nums">{value}</span>
    </button>
  );
}
