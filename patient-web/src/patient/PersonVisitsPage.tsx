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
    <section aria-labelledby="member-visits-heading" className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="min-h-14 rounded-lg border-2 border-slate-300 bg-white px-5 text-lg font-semibold text-slate-900 hover:bg-slate-50"
      >
        ← Back to your family
      </button>

      <div>
        <h1 id="member-visits-heading" className="text-3xl font-bold text-slate-900">
          {member.full_name}
        </h1>
        <p className="mt-2 rounded-xl bg-slate-100 p-4 text-base text-slate-800">
          These numbers are measurements only. They are not a diagnosis.
        </p>
      </div>

      {loading ? <p role="status" className="text-xl text-slate-700">Loading visits…</p> : null}

      {error ? (
        <div role="alert" className="space-y-4 rounded-xl bg-red-50 p-6 text-red-900">
          <p className="text-lg font-medium">We could not load these visits right now.</p>
          <button
            type="button"
            onClick={() => { void load(); }}
            className="min-h-14 rounded-lg bg-red-800 px-6 text-lg font-semibold text-white"
          >
            Try again
          </button>
        </div>
      ) : null}

      {!loading && !error ? (
        visits.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-lg text-slate-700">
            No visits recorded yet.
          </p>
        ) : (
          <div className="space-y-5">
            {visits.map((visit) => {
              const readings = visit.readings ?? [];
              return (
              <article
                key={visit.visit_id}
                className="space-y-4 rounded-2xl border-2 border-slate-200 bg-white p-6 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-2xl font-bold text-slate-900">
                    Visit on {formatSimpleDate(visit.visited_at)}
                  </h2>
                  <span className="rounded-full bg-teal-100 px-4 py-1 text-base font-semibold text-teal-950">
                    {REVIEW_STATUS_LABELS[visit.review_status]}
                  </span>
                </div>

                {visit.doctor_note ? (
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-4">
                    <h3 className="text-base font-bold text-teal-950">Doctor&apos;s advice</h3>
                    <p className="mt-1 text-lg text-slate-900">{visit.doctor_note}</p>
                  </div>
                ) : null}

                {visit.follow_up_date ? (
                  <p className="text-lg text-slate-800">
                    <span className="font-semibold">Next check date:</span> {visit.follow_up_date}
                  </p>
                ) : null}

                {readings.length === 0 ? (
                  <p className="text-base text-slate-700">No measurements recorded on this visit.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-base">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-700">
                          <th className="px-4 py-3">Measurement</th>
                          <th className="px-4 py-3">Value</th>
                          <th className="px-4 py-3">Unit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {readings.map((reading, index) => {
                          const label = reading.glucose_context
                            ? `${READING_NAMES[reading.type]} (${GLUCOSE_CONTEXT_NAMES[reading.glucose_context]})`
                            : READING_NAMES[reading.type];
                          return (
                            <tr key={`${visit.visit_id}-${index}`}>
                              <td className="px-4 py-3 text-slate-900">{label}</td>
                              <td className="px-4 py-3 text-lg font-bold text-slate-900">
                                {formatReadingValue(reading)}
                              </td>
                              <td className="px-4 py-3 text-slate-700">{reading.unit}</td>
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
