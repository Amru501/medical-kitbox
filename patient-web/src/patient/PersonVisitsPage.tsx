import { useCallback, useEffect, useState } from "react";
import {
  fetchPersonVisits,
  formatReadingValue,
  formatSimpleDate,
  GLUCOSE_CONTEXT_NAMES,
  READING_NAMES,
  REVIEW_STATUS_LABELS,
  type PatientMemberSummary,
  type PatientVisitSummary,
} from "./patientApi";

export default function PersonVisitsPage({
  member,
  onBack,
  onSessionExpired,
}: {
  member: PatientMemberSummary;
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [visits, setVisits] = useState<PatientVisitSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setVisits(await fetchPersonVisits(member.id));
    } catch (err) {
      if (err instanceof Error && err.message === "session_expired") {
        onSessionExpired();
      } else {
        setError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [member.id, onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="member-visits-heading" className="space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="min-h-12 rounded-full border border-[#d6d4ce] bg-white px-5 text-base font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
      >
        ← Back to your family
      </button>

      <div>
        <h1 id="member-visits-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
          {member.full_name}
        </h1>
        <p className="mt-3 rounded-2xl border border-[#e6e4df] bg-[#f2f1ed] p-4 text-base text-[#0a0a0a]">
          These numbers are measurements only. They are not a diagnosis.
        </p>
      </div>

      {loading ? <p role="status" className="text-xl text-[#666562]">Loading visits…</p> : null}

      {error ? (
        <div role="alert" className="space-y-4 rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
          <p className="text-lg font-medium">We could not load these visits right now.</p>
          <button
            type="button"
            onClick={() => { void load(); }}
            className="min-h-14 rounded-full bg-red-800 px-6 text-lg font-medium text-white"
          >
            Try again
          </button>
        </div>
      ) : null}

      {!loading && !error ? (
        visits.length === 0 ? (
          <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-lg text-[#666562]">
            No visits recorded yet.
          </p>
        ) : (
          <div className="space-y-5">
            {visits.map((visit) => {
              const readings = visit.readings ?? [];
              return (
                <article
                  key={visit.visit_id}
                  className="space-y-5 rounded-3xl border border-[#e6e4df] bg-white p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-2xl font-semibold tracking-tight text-[#0a0a0a]">
                      Visit on {formatSimpleDate(visit.visited_at)}
                    </h2>
                    <span className="rounded-full border border-[#e6e4df] bg-[#f2f1ed] px-4 py-1 text-sm font-medium text-[#0a0a0a]">
                      {REVIEW_STATUS_LABELS[visit.review_status]}
                    </span>
                  </div>

                  {visit.doctor_note ? (
                    <div className="rounded-2xl border border-[#e6e4df] bg-[#faf9f6] p-4">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-[#666562]">Doctor&apos;s advice</h3>
                      <p className="mt-1.5 text-lg text-[#0a0a0a]">{visit.doctor_note}</p>
                    </div>
                  ) : null}

                  {visit.follow_up_date ? (
                    <p className="text-lg text-[#0a0a0a]">
                      <span className="font-medium text-[#666562]">Next check date:</span> {visit.follow_up_date}
                    </p>
                  ) : null}

                  {readings.length === 0 ? (
                    <p className="text-base text-[#666562]">No measurements recorded on this visit.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-2xl border border-[#e6e4df]">
                      <table className="w-full border-collapse text-left text-base">
                        <thead>
                          <tr className="border-b border-[#e6e4df] bg-[#faf9f6] text-xs font-medium uppercase tracking-wide text-[#666562]">
                            <th className="px-4 py-3">Measurement</th>
                            <th className="px-4 py-3">Value</th>
                            <th className="px-4 py-3">Unit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#efede8]">
                          {readings.map((reading, index) => {
                            const label = reading.glucose_context
                              ? `${READING_NAMES[reading.type]} (${GLUCOSE_CONTEXT_NAMES[reading.glucose_context]})`
                              : READING_NAMES[reading.type];
                            return (
                              <tr key={`${visit.visit_id}-${index}`}>
                                <td className="px-4 py-3.5 text-[#0a0a0a]">{label}</td>
                                <td className="px-4 py-3.5 text-lg font-semibold text-[#0a0a0a] tabular-nums">
                                  {formatReadingValue(reading)}
                                </td>
                                <td className="px-4 py-3.5 text-[#666562]">{reading.unit}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : null}
    </section>
  );
}
