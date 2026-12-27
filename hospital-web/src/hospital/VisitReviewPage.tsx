import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  amendObservation,
  buildReadingRows,
  fetchVisitDetail,
  fetchVisitReview,
  formatDateTimeUtc,
  formatReadingValue,
  OBSERVATION_LABELS,
  submitVisitReview,
  type AmendObservationInput,
  type ObservationRead,
  type ReviewStatus,
  type VisitDetail,
} from "./hospitalApi";

function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function VisitReviewPage({
  visitId,
  onBack,
}: {
  visitId: string;
  onBack: () => void;
}) {
  const [visit, setVisit] = useState<VisitDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [status, setStatus] = useState<ReviewStatus>("reviewed");
  const [note, setNote] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [referralFlag, setReferralFlag] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [amendingId, setAmendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [detail, existingReview] = await Promise.all([
        fetchVisitDetail(visitId),
        fetchVisitReview(visitId),
      ]);
      setVisit(detail);
      if (existingReview) {
        setStatus(existingReview.status);
        setNote(existingReview.note ?? "");
        setFollowUpDate(existingReview.follow_up_date ?? "");
        setReferralFlag(existingReview.referral_flag);
      } else {
        setStatus("reviewed");
        setNote("");
        setFollowUpDate("");
        setReferralFlag(false);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [visitId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveReview = async (nextStatus: ReviewStatus) => {
    setSavingReview(true);
    setReviewMessage(null);
    setReviewError(null);
    try {
      const saved = await submitVisitReview(visitId, {
        status: nextStatus,
        note: note.trim() ? note.trim() : null,
        follow_up_date: followUpDate || null,
        referral_flag: referralFlag,
      });
      setStatus(saved.status);
      setNote(saved.note ?? "");
      setFollowUpDate(saved.follow_up_date ?? "");
      setReferralFlag(saved.referral_flag);
      setReviewMessage("Review saved.");
    } catch {
      setReviewError("Could not save review. Check your connection and try again.");
    } finally {
      setSavingReview(false);
    }
  };

  const handleReviewSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await saveReview(status);
  };

  const handleAmended = (encounterId: string, created: ObservationRead) => {
    setVisit((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        encounters: prev.encounters.map((enc) =>
          enc.id === encounterId
            ? { ...enc, observations: [...(enc.observations ?? []), created] }
            : enc,
        ),
      };
    });
    setAmendingId(null);
  };

  const peopleById = new Map((visit?.people_present ?? []).map((p) => [p.id, p]));

  return (
    <section aria-labelledby="visit-review-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Back to queue
        </button>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? <p role="status" className="text-base text-slate-600">Loading visit…</p> : null}

      {loadError ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load this visit. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !loadError && visit ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h1 id="visit-review-heading" className="text-2xl font-bold text-slate-900">
              Visit review
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Visited: {formatDateTimeUtc(visit.visited_at)}
            </p>
            {visit.notes ? (
              <p className="mt-3 text-sm text-slate-800">Visit notes: {visit.notes}</p>
            ) : null}
          </div>

          <form
            onSubmit={(e) => { void handleReviewSubmit(e); }}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4"
            aria-labelledby="review-form-heading"
          >
            <h2 id="review-form-heading" className="text-lg font-semibold text-slate-900">
              Doctor review
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="block text-sm font-medium text-slate-700">Review status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ReviewStatus)}
                  className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="pending">Pending</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="needs_follow_up">Needs follow-up</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-sm font-medium text-slate-700">Follow-up date</span>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="mt-1 min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-sm font-medium text-slate-700">Advice / review note</span>
              <textarea
                rows={4}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Enter review note or follow-up instructions for the field worker."
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </label>

            <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={referralFlag}
                onChange={(e) => setReferralFlag(e.target.checked)}
                className="h-4 w-4"
              />
              Referral flag
            </label>

            {reviewMessage ? (
              <p role="status" className="rounded-md bg-teal-50 px-3 py-2 text-sm font-medium text-teal-900">
                {reviewMessage}
              </p>
            ) : null}
            {reviewError ? (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
                {reviewError}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={savingReview}
                className="min-h-10 rounded-md bg-teal-800 px-5 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
              >
                {savingReview ? "Saving…" : "Save review"}
              </button>
              <button
                type="button"
                disabled={savingReview}
                onClick={() => { void saveReview("reviewed"); }}
                className="min-h-10 rounded-md border border-teal-800 bg-white px-5 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
              >
                Mark reviewed
              </button>
            </div>
          </form>

          <section aria-labelledby="encounters-heading" className="space-y-4">
            <h2 id="encounters-heading" className="text-lg font-semibold text-slate-900">
              Encounters &amp; readings ({visit.encounters.length})
            </h2>
            {visit.encounters.length === 0 ? (
              <p className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No encounters recorded on this visit.
              </p>
            ) : (
              visit.encounters.map((encounter) => {
                const person = peopleById.get(encounter.person_id);
                const readingRows = buildReadingRows(encounter.observations ?? []);
                return (
                  <article key={encounter.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
                    <h3 className="text-base font-semibold text-slate-900">
                      {person?.full_name ?? encounter.person_id}
                    </h3>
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
                        <dt className="font-medium text-slate-500">Worker follow-up</dt>
                        <dd className="text-slate-900">{encounter.follow_up_date || "—"}</dd>
                      </div>
                    </dl>

                    {readingRows.length === 0 ? (
                      <p className="text-sm text-slate-600">No readings recorded.</p>
                    ) : (
                      <div className="space-y-3">
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full border-collapse text-left text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                                <th className="px-3 py-2">Type</th>
                                <th className="px-3 py-2">Value</th>
                                <th className="px-3 py-2">Unit</th>
                                <th className="px-3 py-2">Source</th>
                                <th className="px-3 py-2">Record note</th>
                                <th className="px-3 py-2"><span className="sr-only">Action</span></th>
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
                                    <td className="px-3 py-2 text-xs text-slate-700">
                                      {isAmendment ? (
                                        <div>
                                          <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                                            Amended
                                          </span>
                                          <span className="ml-2">
                                            {original
                                              ? `Original: ${formatReadingValue(original)} ${original.unit}`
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
                                    <td className="px-3 py-2 text-right">
                                      <button
                                        type="button"
                                        onClick={() => setAmendingId(observation.id)}
                                        className="text-xs font-semibold text-teal-800 hover:underline"
                                      >
                                        Amend
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {amendingId ? (() => {
                          const target = (encounter.observations ?? []).find((o) => o.id === amendingId);
                          if (!target) return null;
                          return (
                            <AmendObservationForm
                              original={target}
                              onCancel={() => setAmendingId(null)}
                              onCreated={(created) => handleAmended(encounter.id, created)}
                            />
                          );
                        })() : null}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}

function AmendObservationForm({
  original,
  onCancel,
  onCreated,
}: {
  original: ObservationRead;
  onCancel: () => void;
  onCreated: (created: ObservationRead) => void;
}) {
  const isBp = original.type === "blood_pressure";
  const [value, setValue] = useState(String(original.value));
  const [diastolic, setDiastolic] = useState(
    original.value_secondary !== null && original.value_secondary !== undefined
      ? String(original.value_secondary)
      : "",
  );
  const [unit, setUnit] = useState(original.unit);
  const [measuredAt, setMeasuredAt] = useState(toLocalDateTimeInput(original.measured_at));
  const [glucoseContext, setGlucoseContext] = useState<"fasting" | "random" | "post_meal">(
    original.glucose_context ?? "fasting",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const numValue = Number(value);
    if (!Number.isFinite(numValue)) {
      setError("Enter a valid numeric value.");
      return;
    }
    const parsedTime = new Date(measuredAt);
    if (Number.isNaN(parsedTime.getTime())) {
      setError("Enter a valid measurement date and time.");
      return;
    }

    const common = {
      unit: unit.trim(),
      measured_at: parsedTime.toISOString(),
      source: "manual" as const,
      client_id: crypto.randomUUID(),
    };

    let payload: AmendObservationInput;
    switch (original.type) {
      case "blood_pressure": {
        const numDiastolic = Number(diastolic);
        if (!Number.isFinite(numDiastolic)) {
          setError("Enter a valid diastolic value.");
          return;
        }
        payload = { ...common, type: "blood_pressure", systolic: numValue, diastolic: numDiastolic };
        break;
      }
      case "glucose":
        payload = { ...common, type: "glucose", value: numValue, glucose_context: glucoseContext };
        break;
      case "pulse":
        payload = { ...common, type: "pulse", value: numValue };
        break;
      case "spo2":
        payload = { ...common, type: "spo2", value: numValue };
        break;
      case "temperature":
        payload = { ...common, type: "temperature", value: numValue };
        break;
      case "muac":
        payload = { ...common, type: "muac", value: numValue };
        break;
    }

    setSubmitting(true);
    try {
      const created = await amendObservation(original.id, payload);
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save amendment.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => { void handleSubmit(e); }}
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-3"
      aria-label="Amend observation"
    >
      <p className="text-sm font-semibold text-amber-950">
        Amend {OBSERVATION_LABELS[original.type]} (original {formatReadingValue(original)} {original.unit} stays recorded)
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="block text-xs font-medium text-slate-700">
            {isBp ? "Corrected systolic" : "Corrected value"}
          </span>
          <input
            type="number"
            step="any"
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm"
          />
        </label>
        {isBp ? (
          <label className="block">
            <span className="block text-xs font-medium text-slate-700">Corrected diastolic</span>
            <input
              type="number"
              step="any"
              required
              value={diastolic}
              onChange={(e) => setDiastolic(e.target.value)}
              className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm"
            />
          </label>
        ) : null}
        <label className="block">
          <span className="block text-xs font-medium text-slate-700">Unit</span>
          <input
            type="text"
            required
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm"
          />
        </label>
        {original.type === "glucose" ? (
          <label className="block">
            <span className="block text-xs font-medium text-slate-700">Glucose context</span>
            <select
              value={glucoseContext}
              onChange={(e) => setGlucoseContext(e.target.value as "fasting" | "random" | "post_meal")}
              className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm"
            >
              <option value="fasting">Fasting</option>
              <option value="random">Random</option>
              <option value="post_meal">After meal</option>
            </select>
          </label>
        ) : null}
        <label className="block">
          <span className="block text-xs font-medium text-slate-700">Measured at</span>
          <input
            type="datetime-local"
            required
            value={measuredAt}
            onChange={(e) => setMeasuredAt(e.target.value)}
            className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-sm"
          />
        </label>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-800">{error}</p>
      ) : null}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="min-h-9 rounded-md bg-teal-800 px-4 text-xs font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
        >
          {submitting ? "Saving…" : "Save amendment"}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="min-h-9 rounded-md border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
