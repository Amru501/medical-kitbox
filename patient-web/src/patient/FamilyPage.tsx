import { useCallback, useEffect, useState } from "react";
import { fetchFamily, type PatientFamilyResponse, type PatientMemberSummary } from "./patientApi";

export default function FamilyPage({
  onSelectMember,
  onSessionExpired,
}: {
  onSelectMember: (member: PatientMemberSummary) => void;
  onSessionExpired: () => void;
}) {
  const [family, setFamily] = useState<PatientFamilyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setFamily(await fetchFamily());
    } catch (err) {
      if (err instanceof Error && err.message === "session_expired") {
        onSessionExpired();
      } else {
        setError(true);
      }
    } finally {
      setLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <p role="status" className="text-xl text-slate-700">Loading your family…</p>;
  }

  if (error) {
    return (
      <div role="alert" className="space-y-4 rounded-xl bg-red-50 p-6 text-red-900">
        <p className="text-lg font-medium">We could not load your family list right now.</p>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-14 rounded-lg bg-red-800 px-6 text-lg font-semibold text-white"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!family) return null;

  return (
    <section aria-labelledby="family-heading" className="space-y-6">
      <div>
        <h1 id="family-heading" className="text-3xl font-bold text-slate-900">
          Your family
        </h1>
        <p className="mt-1 text-lg text-slate-700">
          {family.house_name}, {family.village_or_ward}
        </p>
      </div>

      {family.members.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-lg text-slate-700">
          No family members are shared with this account yet.
        </p>
      ) : (
        <ul className="space-y-4">
          {family.members.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => onSelectMember(member)}
                className="flex min-h-20 w-full items-center justify-between gap-4 rounded-2xl border-2 border-slate-200 bg-white px-6 py-5 text-left shadow-xs hover:border-teal-700"
              >
                <div>
                  <span className="block text-xl font-bold text-slate-900">
                    {member.full_name}
                  </span>
                  <span className="mt-1 block text-base text-slate-700 capitalize">
                    {member.is_head ? "Head of household" : member.relationship_to_head}
                    {member.status !== "active" ? ` · ${member.status}` : ""}
                  </span>
                </div>
                <span className="shrink-0 text-base font-semibold text-teal-800">
                  See visits →
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
