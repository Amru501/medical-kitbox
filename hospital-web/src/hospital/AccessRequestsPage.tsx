import { useCallback, useEffect, useState } from "react";
import {
  approveConsent,
  fetchConsents,
  formatDateTimeUtc,
  rejectConsent,
  revokeConsent,
  type ConsentRead,
  type ConsentStatus,
} from "./hospitalApi";

type DirectionTab = "incoming" | "outgoing" | "all";

const STATUS_STYLES: Record<ConsentStatus, string> = {
  requested: "bg-amber-100 text-amber-900",
  approved: "bg-teal-100 text-teal-900",
  rejected: "bg-slate-200 text-slate-700",
  revoked: "bg-rose-100 text-rose-900",
};

export default function AccessRequestsPage({
  facilityId,
}: {
  facilityId: string | null;
}) {
  const [direction, setDirection] = useState<DirectionTab>("incoming");
  const [items, setItems] = useState<ConsentRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (tab: DirectionTab) => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchConsents(tab));
    } catch {
      setError("Could not load access requests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(direction);
  }, [load, direction]);

  const runAction = async (consentId: string, action: "approve" | "reject" | "revoke") => {
    setBusyId(consentId);
    setError(null);
    try {
      const updated =
        action === "approve"
          ? await approveConsent(consentId)
          : action === "reject"
            ? await rejectConsent(consentId)
            : await revokeConsent(consentId);
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update consent request.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="access-requests-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 id="access-requests-heading" className="text-2xl font-bold text-slate-900">
            Access requests
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Prototype cross-facility consent inbox. Approve, reject, or revoke access grants for your facility.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(direction); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <div role="tablist" aria-label="Request direction" className="flex flex-wrap gap-2">
        {(
          [
            { id: "incoming", label: "Incoming" },
            { id: "outgoing", label: "Outgoing" },
            { id: "all", label: "All" },
          ] as { id: DirectionTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={direction === tab.id}
            onClick={() => setDirection(tab.id)}
            className={`rounded-md px-3.5 py-2 text-sm font-semibold ${
              direction === tab.id
                ? "bg-teal-800 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="text-base text-slate-600">Loading access requests…</p>
      ) : items.length === 0 ? (
        <p className="rounded-md border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No access requests found.
        </p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isIncoming = facilityId !== null && item.source_facility_id === facilityId;
            const canDecide = isIncoming && item.status === "requested";
            const canRevoke = item.status === "approved";
            return (
              <article
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900">
                      Person ID: <span className="font-mono text-xs">{item.person_id}</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Requested: {formatDateTimeUtc(item.requested_at)}
                      {item.decided_at ? ` · Decided: ${formatDateTimeUtc(item.decided_at)}` : ""}
                    </p>
                  </div>
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLES[item.status]}`}>
                    {item.status}
                  </span>
                </div>

                <dl className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="font-medium text-slate-500">Purpose</dt>
                    <dd className="text-slate-900">{item.purpose}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Scope</dt>
                    <dd className="text-slate-900">{item.data_scope.join(", ")}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-slate-500">Duration</dt>
                    <dd className="text-slate-900">{item.duration_days} days</dd>
                  </div>
                </dl>

                {canDecide || canRevoke ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canDecide ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => { void runAction(item.id, "approve"); }}
                          className="min-h-9 rounded-md bg-teal-800 px-4 text-xs font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => { void runAction(item.id, "reject"); }}
                          className="min-h-9 rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {canRevoke ? (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => { void runAction(item.id, "revoke"); }}
                        className="min-h-9 rounded-md border border-rose-700 bg-white px-4 text-xs font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Revoke
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
