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
  requested: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-emerald-50 text-emerald-800 border-emerald-200",
  rejected: "bg-[#f2f1ed] text-[#666562] border-[#e6e4df]",
  revoked: "bg-rose-50 text-rose-800 border-rose-200",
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="access-requests-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
            Access requests
          </h1>
          <p className="mt-1.5 text-sm text-[#666562]">
            Prototype cross-facility consent inbox. Approve, reject, or revoke access grants for your facility.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { void load(direction); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      <div role="tablist" aria-label="Request direction" className="inline-flex flex-wrap gap-1 rounded-full bg-[#f2f1ed] p-1">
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
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
              direction === tab.id
                ? "bg-white text-[#0a0a0a] shadow-xs"
                : "text-[#666562] hover:text-[#0a0a0a]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p role="status" className="text-base text-[#666562]">Loading access requests…</p>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-[#e6e4df] bg-white p-8 text-sm text-[#666562]">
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
                className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-[#0a0a0a]">
                      Person ID: <span className="font-mono text-xs">{item.person_id}</span>
                    </p>
                    <p className="text-xs text-[#666562] tabular-nums">
                      Requested: {formatDateTimeUtc(item.requested_at)}
                      {item.decided_at ? ` · Decided: ${formatDateTimeUtc(item.decided_at)}` : ""}
                    </p>
                  </div>
                  <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[item.status]}`}>
                    {item.status}
                  </span>
                </div>

                <dl className="grid gap-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Purpose</dt>
                    <dd className="mt-1 text-[#0a0a0a]">{item.purpose}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Scope</dt>
                    <dd className="mt-1 text-[#0a0a0a]">{item.data_scope.join(", ")}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Duration</dt>
                    <dd className="mt-1 text-[#0a0a0a]">{item.duration_days} days</dd>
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
                          className="min-h-9 rounded-full bg-[#0a0a0a] px-5 text-xs font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => { void runAction(item.id, "reject"); }}
                          className="min-h-9 rounded-full border border-[#d6d4ce] bg-white px-5 text-xs font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-60"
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
                        className="min-h-9 rounded-full border border-rose-200 bg-rose-50 px-5 text-xs font-medium text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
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
