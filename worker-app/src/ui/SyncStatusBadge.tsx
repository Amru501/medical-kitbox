import type { QueueState } from "../sync/queue";

const STATE_STYLES: Record<QueueState, string> = {
  Draft: "bg-slate-100 text-slate-700",
  Queued: "bg-amber-100 text-amber-900",
  Syncing: "bg-sky-100 text-sky-900",
  Synced: "bg-teal-100 text-teal-900",
  Failed: "bg-red-100 text-red-900",
  "Needs review": "bg-orange-100 text-orange-950",
};

export function SyncStatusBadge({ state }: { state: QueueState }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${STATE_STYLES[state]}`}
    >
      {state}
    </span>
  );
}
