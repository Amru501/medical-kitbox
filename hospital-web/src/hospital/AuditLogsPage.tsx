import { useCallback, useEffect, useState } from "react";
import { fetchAuditLogs, formatDateTimeUtc, type AuditLogItem } from "./hospitalApi";

const PAGE_SIZE = 50;

export default function AuditLogsPage() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async (nextOffset: number) => {
    setLoading(true);
    setError(false);
    try {
      const page = await fetchAuditLogs(nextOffset, PAGE_SIZE);
      setItems(page.items);
      setTotal(page.total);
      setOffset(page.offset);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  const canPrev = offset > 0;
  const canNext = offset + PAGE_SIZE < total;

  return (
    <section aria-labelledby="audit-logs-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="audit-logs-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Audit logs
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Read-only facility audit trail ({total} event{total === 1 ? "" : "s"}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(offset); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      {loading ? <p role="status" className="text-base text-[#666562]">Loading audit logs…</p> : null}

      {error ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load audit logs. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        items.length === 0 ? (
          <p className="rounded-2xl border border-[#e6e4df] bg-white p-8 text-sm text-[#666562]">
            No audit events recorded yet.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Resource</th>
                    <th className="px-4 py-3">Actor ID</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-4 py-3">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efede8]">
                  {items.map((item) => (
                    <tr key={item.id} className="transition hover:bg-[#faf9f6]">
                      <td className="px-4 py-3 whitespace-nowrap text-[#666562] tabular-nums">
                        {formatDateTimeUtc(item.timestamp)}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#0a0a0a]">{item.action}</td>
                      <td className="px-4 py-3 text-[#666562]">
                        {item.resource_type}
                        {item.resource_id ? (
                          <span className="ml-1 font-mono text-[#9a9893]">{item.resource_id.slice(0, 8)}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#666562]">
                        {item.actor_id ? item.actor_id.slice(0, 8) : "—"}
                      </td>
                      <td className="px-4 py-3 text-[#0a0a0a]">{item.result}</td>
                      <td className="px-4 py-3 font-mono text-[#666562]">
                        {item.metadata ? JSON.stringify(item.metadata) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-sm text-[#666562]">
              <span className="tabular-nums">
                Showing {offset + 1}–{Math.min(offset + items.length, total)} of {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => { void load(Math.max(0, offset - PAGE_SIZE)); }}
                  className="min-h-9 rounded-full border border-[#d6d4ce] bg-white px-4 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => { void load(offset + PAGE_SIZE); }}
                  className="min-h-9 rounded-full border border-[#d6d4ce] bg-white px-4 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
