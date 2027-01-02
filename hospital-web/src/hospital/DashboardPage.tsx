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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="dashboard-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Dashboard
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Visit counts by review status for your facility.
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

      {loading ? (
        <p role="status" className="mt-8 text-base text-[#666562]">Loading review counts…</p>
      ) : null}

      {error ? (
        <div role="alert" className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load dashboard counts. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error && counts ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
  const dot =
    tone === "amber"
      ? "bg-amber-500"
      : tone === "teal"
        ? "bg-emerald-500"
        : tone === "rose"
          ? "bg-rose-500"
          : "bg-[#0a0a0a]";

  return (
    <button
      type="button"
      onClick={onClick}
      className="group rounded-2xl border border-[#e6e4df] bg-white p-6 text-left transition hover:border-[#c8c5be] hover:bg-[#fdfcfa]"
    >
      <span className="flex items-center gap-2 text-sm font-medium text-[#666562]">
        <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
        {label}
      </span>
      <span className="mt-4 block text-4xl font-semibold tracking-tight text-[#0a0a0a] tabular-nums">
        {value}
      </span>
    </button>
  );
}
