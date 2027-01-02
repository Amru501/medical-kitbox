import type { QueueState } from "../sync/queue";

const STATE_STYLES: Record<QueueState, string> = {
  Draft: "bg-[#f2f1ed] text-[#666562] border-[#e6e4df]",
  Queued: "bg-amber-50 text-amber-800 border-amber-200",
  Syncing: "bg-sky-50 text-sky-800 border-sky-200",
  Synced: "bg-emerald-50 text-emerald-800 border-emerald-200",
  Failed: "bg-red-50 text-red-800 border-red-200",
  "Needs review": "bg-orange-50 text-orange-900 border-orange-200",
};

export function SyncStatusBadge({ state }: { state: QueueState }) {
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${STATE_STYLES[state]}`}
    >
      {state}
    </span>
  );
}
