import { useCallback, useEffect, useState } from "react";
import {
  buildReadingRows,
  fetchPersonHealthProfileHistory,
  fetchPersonTrends,
  fetchPersonVisits,
  formatDateTimeUtc,
  formatReadingValue,
  OBSERVATION_LABELS,
  OBSERVATION_TYPES,
  type HealthProfileSnapshot,
  type ObservationType,
  type PersonRead,
  type PersonVisitItem,
  type TrendPoint,
} from "./hospitalApi";
import TrendChart from "./TrendChart";

export default function PersonPage({
  person,
  onBack,
}: {
  person: PersonRead;
  onBack: () => void;
}) {
  const [profiles, setProfiles] = useState<HealthProfileSnapshot[]>([]);
  const [visits, setVisits] = useState<PersonVisitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [trendType, setTrendType] = useState<ObservationType>("pulse");
  const [trendPoints, setTrendPoints] = useState<TrendPoint[]>([]);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const [profileHistory, visitHistory] = await Promise.all([
        fetchPersonHealthProfileHistory(person.id),
        fetchPersonVisits(person.id),
      ]);
      setProfiles(profileHistory);
      setVisits(visitHistory);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [person.id]);

  const loadTrend = useCallback(async (type: ObservationType) => {
    setTrendLoading(true);
    setTrendError(false);
    try {
      setTrendPoints(await fetchPersonTrends(person.id, type));
    } catch {
      setTrendError(true);
      setTrendPoints([]);
    } finally {
      setTrendLoading(false);
    }
  }, [person.id]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    void loadTrend(trendType);
  }, [loadTrend, trendType]);

  return (
    <section aria-labelledby="person-heading" className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Back to household
        </button>
        <button
          type="button"
          onClick={() => {
            void loadDetails();
            void loadTrend(trendType);
          }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h1 id="person-heading" className="text-2xl font-bold text-slate-900">
          {person.full_name}
        </h1>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="font-medium text-slate-500">Date of birth</dt>
            <dd className="text-slate-900">{person.date_of_birth}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Sex</dt>
            <dd className="text-slate-900">{person.sex}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Blood group</dt>
            <dd className="text-slate-900">{person.blood_group}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-500">Status</dt>
            <dd className="text-slate-900">
              {person.status}
              {person.status_date ? ` (${person.status_date})` : ""}
            </dd>
          </div>
        </dl>
      </div>

      <section aria-labelledby="trends-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="trends-heading" className="text-lg font-semibold text-slate-900">
              Trends
            </h2>
            <p className="text-xs text-slate-600">
              Measurements and units only. No diagnosis or range labels are shown.
            </p>
          </div>
          <div role="tablist" aria-label="Observation type" className="flex flex-wrap gap-1">
            {OBSERVATION_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={trendType === type}
                onClick={() => setTrendType(type)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  trendType === type
                    ? "bg-teal-800 text-white"
                    : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {OBSERVATION_LABELS[type]}
              </button>
            ))}
          </div>
        </div>

        {trendLoading ? (
          <p role="status" className="text-sm text-slate-600">Loading trend data…</p>
        ) : trendError ? (
          <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            Could not load trend data.
          </p>
        ) : (
          <TrendChart title={OBSERVATION_LABELS[trendType]} points={trendPoints} />
        )}
      </section>

      {loading ? <p role="status" className="text-base text-slate-600">Loading clinical history…</p> : null}

      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load health profile or visit history.
        </div>
      ) : null}

      {!loading && !error ? (
        <>
          <section aria-labelledby="visit-history-heading" className="space-y-4">
            <h2 id="visit-history-heading" className="text-lg font-semibold text-slate-900">
              Visit history &amp; readings ({visits.length})
            </h2>
            {visits.length === 0 ? (
              <p className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No visits recorded for this person yet.
              </p>
            ) : (
              <div className="space-y-4">
                {visits.map(({ visit, encounter }) => {
                  const readingRows = buildReadingRows(encounter?.observations ?? []);
                  return (
                    <article key={visit.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-base font-semibold text-slate-900">
                          Visit on {formatDateTimeUtc(visit.visited_at)}
                        </h3>
                        {encounter?.referral_flag ? (
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-900">
                            Referral flagged
                          </span>
                        ) : null}
                      </div>

                      {encounter ? (
                        <dl className="grid gap-3 text-sm sm:grid-cols-3">
                          <div>
                            <dt className="font-medium text-slate-500">Symptoms</dt>
                            <dd className="text-slate-900">{encounter.symptoms_text || "—"}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-slate-500">Medicine changes</dt>
                            <dd className="text-slate-900">{encounter.medicine_changes || "—"}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-slate-500">Follow-up date</dt>
                            <dd className="text-slate-900">{encounter.follow_up_date || "—"}</dd>
                          </div>
                        </dl>
                      ) : null}

                      {readingRows.length === 0 ? (
                        <p className="text-sm text-slate-600">No readings recorded on this visit.</p>
                      ) : (
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full border-collapse text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                                <th className="px-3 py-2">Type</th>
                                <th className="px-3 py-2">Value</th>
                                <th className="px-3 py-2">Unit</th>
                                <th className="px-3 py-2">Source</th>
                                <th className="px-3 py-2">Measured</th>
                                <th className="px-3 py-2">Record note</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {readingRows.map(({ observation, original, amendedByIds }) => {
                                const typeLabel = observation.glucose_context
                                  ? `${OBSERVATION_LABELS[observation.type]} (${observation.glucose_context})`
                                  : OBSERVATION_LABELS[observation.type];
                                const isAmendment = Boolean(observation.amends_id);
                                return (
                                  <tr key={observation.id} className={isAmendment ? "bg-amber-50/50" : undefined}>
                                    <td className="px-3 py-2 font-medium text-slate-900">{typeLabel}</td>
                                    <td className="px-3 py-2 font-semibold text-slate-900">
                                      {formatReadingValue(observation)}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700">{observation.unit}</td>
                                    <td className="px-3 py-2 text-slate-700">{observation.source}</td>
                                    <td className="px-3 py-2 text-slate-600">
                                      {formatDateTimeUtc(observation.measured_at)}
                                    </td>
                                    <td className="px-3 py-2 text-xs text-slate-700">
                                      {isAmendment ? (
                                        <div>
                                          <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                                            Amended
                                          </span>
                                          <span className="ml-2 block sm:inline">
                                            {original
                                              ? `Original: ${formatReadingValue(original)} ${original.unit} (${formatDateTimeUtc(original.measured_at)})`
                                              : `Amends ${observation.amends_id}`}
                                          </span>
                                        </div>
                                      ) : amendedByIds.length > 0 ? (
                                        <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                          Original (amended later)
                                        </span>
                                      ) : (
                                        "Original"
                                      )}
                                    </td>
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
            )}
          </section>

          <section aria-labelledby="profile-history-heading" className="space-y-4">
            <h2 id="profile-history-heading" className="text-lg font-semibold text-slate-900">
              Health profile history ({profiles.length})
            </h2>
            {profiles.length === 0 ? (
              <p className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No health profile versions recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {profiles.map((profile) => (
                  <article key={profile.version} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">
                        Version {profile.version}
                      </h3>
                      <span className="text-xs text-slate-600">
                        {formatDateTimeUtc(profile.created_at)}
                      </span>
                    </div>
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="font-medium text-slate-500">Conditions</dt>
                        <dd className="text-slate-900">
                          {profile.conditions?.length ? profile.conditions.join(", ") : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-500">Allergies</dt>
                        <dd className="text-slate-900">
                          {profile.allergies?.length ? profile.allergies.join(", ") : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-500">Medicines</dt>
                        <dd className="text-slate-900">
                          {profile.medicines?.length
                            ? profile.medicines.map((m) => `${m.name} (${m.dose_as_told}, since ${m.start_date})`).join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-500">Family history</dt>
                        <dd className="text-slate-900">
                          {profile.family_history?.length
                            ? profile.family_history.map((f) => `${f.condition} (${f.relationship})`).join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-500">Past surgeries / hospital stays</dt>
                        <dd className="text-slate-900">
                          {profile.past_surgeries_or_hospital_stays?.length
                            ? profile.past_surgeries_or_hospital_stays
                                .map((s) => `${s.kind}: ${s.details}${s.date ? ` (${s.date})` : ""}`)
                                .join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-medium text-slate-500">Habits &amp; disability</dt>
                        <dd className="text-slate-900">
                          {[
                            profile.tobacco_habits ? `Tobacco: ${profile.tobacco_habits}` : null,
                            profile.alcohol_habits ? `Alcohol: ${profile.alcohol_habits}` : null,
                            profile.disability ? `Disability: ${profile.disability}` : null,
                          ].filter(Boolean).join("; ") || "—"}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="font-medium text-slate-500">Notes for doctor</dt>
                        <dd className="text-slate-900">{profile.notes_for_doctor || "—"}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}
