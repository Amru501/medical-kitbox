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
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  reviewed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  needs_follow_up: "bg-rose-50 text-rose-800 border-rose-200",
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
    <section aria-labelledby="household-heading" className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Back to households
        </button>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-10 rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        >
          Refresh
        </button>
      </div>

      {loading ? <p role="status" className="text-base text-[#666562]">Loading household…</p> : null}

      {error ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Could not load this household. Check your connection and try again.
        </div>
      ) : null}

      {!loading && !error && household ? (
        <>
          <div className="rounded-2xl border border-[#e6e4df] bg-white p-6">
            <h1 id="household-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
              {household.house_name}
            </h1>
            <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Building number</dt>
                <dd className="mt-1 text-base text-[#0a0a0a]">{household.building_number}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Village or ward</dt>
                <dd className="mt-1 text-base text-[#0a0a0a]">{household.village_or_ward}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">Consent</dt>
                <dd className="mt-1 text-base text-[#0a0a0a]">
                  {household.consent_recorded_at
                    ? `Recorded (${household.consent_recorded_at.slice(0, 10)})`
                    : "Not recorded"}
                </dd>
              </div>
            </dl>
          </div>

          <section aria-labelledby="active-members-heading" className="space-y-3">
            <h2 id="active-members-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Active members ({activeMembers.length})
            </h2>
            {activeMembers.length === 0 ? (
              <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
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
              <h2 id="former-members-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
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
            <h2 id="household-visits-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Visits ({visits.length})
            </h2>
            {visits.length === 0 ? (
              <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm text-[#666562]">
                No visits recorded for this household yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
                      <th className="px-5 py-3.5">Visited</th>
                      <th className="px-5 py-3.5">Review status</th>
                      <th className="px-5 py-3.5">Follow-up date</th>
                      <th className="px-5 py-3.5">Referral</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efede8]">
                    {visits.map((visit) => (
                      <tr key={visit.id} className="transition hover:bg-[#faf9f6]">
                        <td className="px-5 py-4 text-[#0a0a0a]">
                          {onSelectVisit ? (
                            <button
                              type="button"
                              onClick={() => onSelectVisit(visit.id)}
                              className="font-medium text-[#0a0a0a] underline decoration-[#d6d4ce] underline-offset-4 hover:decoration-[#0a0a0a]"
                            >
                              {formatDateTimeUtc(visit.visited_at)}
                            </button>
                          ) : (
                            formatDateTimeUtc(visit.visited_at)
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${REVIEW_STYLES[visit.review_status]}`}>
                            {REVIEW_LABELS[visit.review_status]}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-[#666562]">{visit.review_follow_up_date ?? "—"}</td>
                        <td className="px-5 py-4 text-[#666562]">{visit.review_referral_flag ? "Yes" : "No"}</td>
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
    <div className="overflow-x-auto rounded-2xl border border-[#e6e4df] bg-white">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[#e6e4df] text-xs font-medium tracking-wide text-[#666562] uppercase">
            <th className="px-5 py-3.5">Name</th>
            <th className="px-5 py-3.5">Date of birth</th>
            <th className="px-5 py-3.5">Relationship</th>
            <th className="px-5 py-3.5">Status</th>
            <th className="px-5 py-3.5"><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#efede8]">
          {members.map((person) => (
            <tr key={person.id} className="transition hover:bg-[#faf9f6]">
              <td className="px-5 py-4 font-medium text-[#0a0a0a]">
                <button
                  type="button"
                  onClick={() => onSelectPerson(person)}
                  className="text-left font-medium text-[#0a0a0a] underline decoration-[#d6d4ce] underline-offset-4 hover:decoration-[#0a0a0a]"
                >
                  {person.full_name}
                </button>
                {person.id === headPersonId ? (
                  <span className="ml-2 inline-block rounded-full border border-[#e6e4df] bg-[#f2f1ed] px-2.5 py-0.5 text-xs font-medium text-[#0a0a0a]">
                    Head
                  </span>
                ) : null}
              </td>
              <td className="px-5 py-4 text-[#666562] tabular-nums">{person.date_of_birth}</td>
              <td className="px-5 py-4 text-[#666562]">{person.relationship_to_head}</td>
              <td className="px-5 py-4 text-[#666562]">
                {STATUS_LABELS[person.status]}
                {person.status_date ? ` (${person.status_date})` : ""}
              </td>
              <td className="px-5 py-4 text-right">
                <button
                  type="button"
                  onClick={() => onSelectPerson(person)}
                  className="rounded-full border border-[#d6d4ce] bg-white px-3.5 py-1 text-xs font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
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
