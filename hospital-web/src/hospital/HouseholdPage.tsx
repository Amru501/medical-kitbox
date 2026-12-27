import { useCallback, useEffect, useState } from "react";
import {
  fetchAllHospitalVisits,
  fetchHouseholdDetail,
  formatDateTimeUtc,
  type HouseholdDetail,
  type HospitalVisitItem,
  type PersonRead,
} from "./hospitalApi";

const REVIEW_LABELS: Record<HospitalVisitItem["review_status"], string> = {
  pending: "Pending",
  reviewed: "Reviewed",
  needs_follow_up: "Needs follow-up",
};

const REVIEW_STYLES: Record<HospitalVisitItem["review_status"], string> = {
  pending: "bg-amber-100 text-amber-900",
  reviewed: "bg-teal-100 text-teal-900",
  needs_follow_up: "bg-rose-100 text-rose-900",
};

const STATUS_LABELS: Record<PersonRead["status"], string> = {
  active: "Active",
  deceased: "Deceased",
  moved: "Moved",
};

export default function HouseholdPage({
  householdId,
  onBack,
  onSelectPerson,
  onSelectVisit,
}: {
  householdId: string;
  onBack: () => void;
  onSelectPerson: (person: PersonRead) => void;
  onSelectVisit?: (visitId: string) => void;
}) {
  const [household, setHousehold] = useState<HouseholdDetail | null>(null);
  const [visits, setVisits] = useState<HospitalVisitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const [detail, allVisits] = await Promise.all([
        fetchHouseholdDetail(householdId),
        fetchAllHospitalVisits(),
      ]);
      setHousehold(detail);
      setVisits(
        allVisits
          .filter((visit) => visit.household_id === householdId)
          .sort((a, b) => b.visited_at.localeCompare(a.visited_at)),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [householdId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeMembers = household?.people.filter((p) => p.status === "active") ?? [];
  const formerMembers = household?.people.filter((p) => p.status !== "active") ?? [];

  return (
    <section aria-labelledby="household-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Back to households
        </button>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? <p role="status" className="text-base text-slate-600">Loading household…</p> : null}

      {error ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load this household. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error && household ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h1 id="household-heading" className="text-2xl font-bold text-slate-900">
              {household.house_name}
            </h1>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="font-medium text-slate-500">Building number</dt>
                <dd className="text-slate-900">{household.building_number}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-500">Village or ward</dt>
                <dd className="text-slate-900">{household.village_or_ward}</dd>
              </div>
              <div>
                <dt className="font-medium text-slate-500">Consent</dt>
                <dd className="text-slate-900">
                  {household.consent_recorded_at
                    ? `Recorded (${household.consent_recorded_at.slice(0, 10)})`
                    : "Not recorded"}
                </dd>
              </div>
            </dl>
          </div>

          <section aria-labelledby="active-members-heading" className="space-y-3">
            <h2 id="active-members-heading" className="text-lg font-semibold text-slate-900">
              Active members ({activeMembers.length})
            </h2>
            {activeMembers.length === 0 ? (
              <p className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No active members recorded.
              </p>
            ) : (
              <MemberTable
                members={activeMembers}
                headPersonId={household.head_person_id}
                onSelectPerson={onSelectPerson}
              />
            )}
          </section>

          {formerMembers.length > 0 ? (
            <section aria-labelledby="former-members-heading" className="space-y-3">
              <h2 id="former-members-heading" className="text-lg font-semibold text-slate-900">
                Moved or deceased members ({formerMembers.length})
              </h2>
              <MemberTable
                members={formerMembers}
                headPersonId={household.head_person_id}
                onSelectPerson={onSelectPerson}
              />
            </section>
          ) : null}

          <section aria-labelledby="household-visits-heading" className="space-y-3">
            <h2 id="household-visits-heading" className="text-lg font-semibold text-slate-900">
              Visits ({visits.length})
            </h2>
            {visits.length === 0 ? (
              <p className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No visits recorded for this household yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
                      <th className="px-4 py-3">Visited</th>
                      <th className="px-4 py-3">Review status</th>
                      <th className="px-4 py-3">Follow-up date</th>
                      <th className="px-4 py-3">Referral</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {visits.map((visit) => (
                      <tr key={visit.id}>
                        <td className="px-4 py-3 text-slate-900">
                          {onSelectVisit ? (
                            <button
                              type="button"
                              onClick={() => onSelectVisit(visit.id)}
                              className="font-semibold text-teal-800 hover:underline"
                            >
                              {formatDateTimeUtc(visit.visited_at)}
                            </button>
                          ) : (
                            formatDateTimeUtc(visit.visited_at)
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${REVIEW_STYLES[visit.review_status]}`}>
                            {REVIEW_LABELS[visit.review_status]}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{visit.review_follow_up_date ?? "—"}</td>
                        <td className="px-4 py-3 text-slate-700">{visit.review_referral_flag ? "Yes" : "No"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}

function MemberTable({
  members,
  headPersonId,
  onSelectPerson,
}: {
  members: PersonRead[];
  headPersonId: string | null;
  onSelectPerson: (person: PersonRead) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase">
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Date of birth</th>
            <th className="px-4 py-3">Relationship</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3"><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {members.map((person) => (
            <tr key={person.id} className="hover:bg-slate-50">
              <td className="px-4 py-3 font-medium text-slate-900">
                <button
                  type="button"
                  onClick={() => onSelectPerson(person)}
                  className="text-left font-semibold text-teal-800 hover:underline"
                >
                  {person.full_name}
                </button>
                {person.id === headPersonId ? (
                  <span className="ml-2 inline-block rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-900">
                    Head
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3 text-slate-700">{person.date_of_birth}</td>
              <td className="px-4 py-3 text-slate-700">{person.relationship_to_head}</td>
              <td className="px-4 py-3 text-slate-700">
                {STATUS_LABELS[person.status]}
                {person.status_date ? ` (${person.status_date})` : ""}
              </td>
              <td className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => onSelectPerson(person)}
                  className="text-sm font-semibold text-teal-800 hover:underline"
                >
                  View
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
