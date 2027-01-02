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
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Back to household
        </button>
        <button
          type="button"
          onClick={() => {
            void loadDetails();
            void loadTrend(trendType);
          }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      <div className="rounded-2xl border border-[#e6e4df] bg-white p-6">
        <h1 id="person-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
          {person.full_name}
        </h1>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Date of birth</dt>
            <dd className="mt-1 text-base text-[#0a0a0a] tabular-nums">{person.date_of_birth}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Sex</dt>
            <dd className="mt-1 text-base text-[#0a0a0a]">{person.sex}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Blood group</dt>
            <dd className="mt-1 text-base text-[#0a0a0a]">{person.blood_group}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Status</dt>
            <dd className="mt-1 text-base text-[#0a0a0a]">
              {person.status}
              {person.status_date ? ` (${person.status_date})` : ""}
            </dd>
          </div>
        </dl>
      </div>

      <section aria-labelledby="trends-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="trends-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Trends
            </h2>
            <p className="text-xs text-[#666562]">
              Measurements and units only. No diagnosis or range labels are shown.
            </p>
          </div>
          <div role="tablist" aria-label="Observation type" className="flex flex-wrap gap-1 rounded-full bg-[#f2f1ed] p-1">
            {OBSERVATION_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={trendType === type}
                onClick={() => setTrendType(type)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  trendType === type
                    ? "bg-white text-[#0a0a0a] shadow-xs"
                    : "text-[#666562] hover:text-[#0a0a0a]"
                }`}
              >
                {OBSERVATION_LABELS[type]}
              </button>
            ))}
          </div>
        </div>

        {trendLoading ? (
          <p role="status" className="text-sm text-[#666562]">Loading trend data…</p>
        ) : trendError ? (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            Could not load trend data.
          </p>
        ) : (
          <TrendChart title={OBSERVATION_LABELS[trendType]} points={trendPoints} />
        )}
      </section>

      {loading ? <p role="status" className="text-base text-[#666562]">Loading clinical history…</p> : null}

      {error ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load health profile or visit history.
        </div>
      ) : null}

      {!loading && !error ? (
        <>
          <section aria-labelledby="visit-history-heading" className="space-y-4">
            <h2 id="visit-history-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Visit history &amp; readings ({visits.length})
            </h2>
            {visits.length === 0 ? (
              <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
                No visits recorded for this person yet.
              </p>
            ) : (
              <div className="space-y-4">
                {visits.map(({ visit, encounter }) => {
                  const readingRows = buildReadingRows(encounter?.observations ?? []);
                  return (
                    <article key={visit.id} className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-6">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="text-base font-semibold text-[#0a0a0a]">
                          Visit on {formatDateTimeUtc(visit.visited_at)}
                        </h3>
                        {encounter?.referral_flag ? (
                          <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-800">
                            Referral flagged
                          </span>
                        ) : null}
                      </div>

                      {encounter ? (
                        <dl className="grid gap-4 text-sm sm:grid-cols-3">
                          <div>
                            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Symptoms</dt>
                            <dd className="mt-1 text-[#0a0a0a]">{encounter.symptoms_text || "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Medicine changes</dt>
                            <dd className="mt-1 text-[#0a0a0a]">{encounter.medicine_changes || "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Follow-up date</dt>
                            <dd className="mt-1 text-[#0a0a0a]">{encounter.follow_up_date || "—"}</dd>
                          </div>
                        </dl>
                      ) : null}

                      {readingRows.length === 0 ? (
                        <p className="text-sm text-[#666562]">No readings recorded on this visit.</p>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#e6e4df]">
                          <table className="w-full border-collapse text-left text-sm">
                            <thead>
                              <tr className="border-b border-[#e6e4df] bg-[#faf9f6] text-xs font-medium tracking-wide text-[#666562] uppercase">
                                <th className="px-4 py-2.5">Type</th>
                                <th className="px-4 py-2.5">Value</th>
                                <th className="px-4 py-2.5">Unit</th>
                                <th className="px-4 py-2.5">Source</th>
                                <th className="px-4 py-2.5">Measured</th>
                                <th className="px-4 py-2.5">Record note</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#efede8]">
                              {readingRows.map(({ observation, original, amendedByIds }) => {
                                const typeLabel = observation.glucose_context
                                  ? `${OBSERVATION_LABELS[observation.type]} (${observation.glucose_context})`
                                  : OBSERVATION_LABELS[observation.type];
                                const isAmendment = Boolean(observation.amends_id);
                                return (
                                  <tr key={observation.id} className={isAmendment ? "bg-amber-50/40" : undefined}>
                                    <td className="px-4 py-3 font-medium text-[#0a0a0a]">{typeLabel}</td>
                                    <td className="px-4 py-3 font-semibold text-[#0a0a0a] tabular-nums">
                                      {formatReadingValue(observation)}
                                    </td>
                                    <td className="px-4 py-3 text-[#666562]">{observation.unit}</td>
                                    <td className="px-4 py-3 text-[#666562]">{observation.source}</td>
                                    <td className="px-4 py-3 text-[#666562] tabular-nums">
                                      {formatDateTimeUtc(observation.measured_at)}
                                    </td>
                                    <td className="px-4 py-3 text-xs text-[#666562]">
                                      {isAmendment ? (
                                        <div>
                                          <span className="inline-block rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800">
                                            Amended
                                          </span>
                                          <span className="ml-2 block sm:inline">
                                            {original
                                              ? `Original: ${formatReadingValue(original)} ${original.unit} (${formatDateTimeUtc(original.measured_at)})`
                                              : `Amends ${observation.amends_id}`}
                                          </span>
                                        </div>
                                      ) : amendedByIds.length > 0 ? (
                                        <span className="inline-block rounded-full border border-[#e6e4df] bg-[#f2f1ed] px-2 py-0.5 font-medium text-[#0a0a0a]">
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
            <h2 id="profile-history-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Health profile history ({profiles.length})
            </h2>
            {profiles.length === 0 ? (
              <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
                No health profile versions recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {profiles.map((profile) => (
                  <article key={profile.version} className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-base font-semibold text-[#0a0a0a]">
                        Version {profile.version}
                      </h3>
                      <span className="text-xs text-[#666562] tabular-nums">
                        {formatDateTimeUtc(profile.created_at)}
                      </span>
                    </div>
                    <dl className="grid gap-4 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Conditions</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {profile.conditions?.length ? profile.conditions.join(", ") : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Allergies</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {profile.allergies?.length ? profile.allergies.join(", ") : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Medicines</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {profile.medicines?.length
                            ? profile.medicines.map((m) => `${m.name} (${m.dose_as_told}, since ${m.start_date})`).join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Family history</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {profile.family_history?.length
                            ? profile.family_history.map((f) => `${f.condition} (${f.relationship})`).join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Past surgeries / hospital stays</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {profile.past_surgeries_or_hospital_stays?.length
                            ? profile.past_surgeries_or_hospital_stays
                                .map((s) => `${s.kind}: ${s.details}${s.date ? ` (${s.date})` : ""}`)
                                .join("; ")
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Habits &amp; disability</dt>
                        <dd className="mt-1 text-[#0a0a0a]">
                          {[
                            profile.tobacco_habits ? `Tobacco: ${profile.tobacco_habits}` : null,
                            profile.alcohol_habits ? `Alcohol: ${profile.alcohol_habits}` : null,
                            profile.disability ? `Disability: ${profile.disability}` : null,
                          ].filter(Boolean).join("; ") || "—"}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Notes for doctor</dt>
                        <dd className="mt-1 text-[#0a0a0a]">{profile.notes_for_doctor || "—"}</dd>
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
