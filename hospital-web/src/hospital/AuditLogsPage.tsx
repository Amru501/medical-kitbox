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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="audit-logs-heading" className="text-2xl font-bold text-slate-900">
            Audit logs
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Read-only facility audit trail ({total} event{total === 1 ? "" : "s"}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(offset); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? <p role="status" className="text-base text-slate-600">Loading audit logs…</p> : null}

      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load audit logs. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error ? (
        items.length === 0 ? (
          <p className="rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No audit events recorded yet.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold tracking-wide text-slate-600 uppercase">
                    <th className="px-3 py-2.5">Timestamp</th>
                    <th className="px-3 py-2.5">Action</th>
                    <th className="px-3 py-2.5">Resource</th>
                    <th className="px-3 py-2.5">Actor ID</th>
                    <th className="px-3 py-2.5">Result</th>
                    <th className="px-3 py-2.5">Metadata</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {formatDateTimeUtc(item.timestamp)}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-900">{item.action}</td>
                      <td className="px-3 py-2 text-slate-700">
                        {item.resource_type}
                        {item.resource_id ? (
                          <span className="ml-1 font-mono text-slate-500">{item.resource_id.slice(0, 8)}</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {item.actor_id ? item.actor_id.slice(0, 8) : "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{item.result}</td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {item.metadata ? JSON.stringify(item.metadata) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-sm text-slate-700">
              <span>
                Showing {offset + 1}–{Math.min(offset + items.length, total)} of {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => { void load(Math.max(0, offset - PAGE_SIZE)); }}
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => { void load(offset + PAGE_SIZE); }}
                  className="min-h-9 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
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
