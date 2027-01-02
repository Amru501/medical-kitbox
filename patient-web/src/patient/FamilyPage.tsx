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
    return <p role="status" className="text-xl text-[#666562]">Loading your family…</p>;
  }

  if (error) {
    return (
      <div role="alert" className="space-y-4 rounded-2xl border border-red-200 bg-red-50 p-6 text-red-900">
        <p className="text-lg font-medium">We could not load your family list right now.</p>
        <button
          type="button"
          onClick={() => { void load(); }}
          className="min-h-14 rounded-full bg-red-800 px-6 text-lg font-medium text-white"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!family) return null;

  return (
    <section aria-labelledby="family-heading" className="space-y-8">
      <div>
        <h1 id="family-heading" className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
          Your family
        </h1>
        <p className="mt-1.5 text-lg text-[#666562]">
          {family.house_name}, {family.village_or_ward}
        </p>
      </div>

      {family.members.length === 0 ? (
        <p className="rounded-2xl border border-[#e6e4df] bg-white p-6 text-lg text-[#666562]">
          No family members are shared with this account yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {family.members.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => onSelectMember(member)}
                className="flex min-h-20 w-full items-center justify-between gap-4 rounded-2xl border border-[#e6e4df] bg-white px-6 py-5 text-left transition hover:border-[#c8c5be] hover:bg-[#fdfcfa]"
              >
                <div>
                  <span className="block text-xl font-semibold tracking-tight text-[#0a0a0a]">
                    {member.full_name}
                  </span>
                  <span className="mt-1 block text-base text-[#666562] capitalize">
                    {member.is_head ? "Head of household" : member.relationship_to_head}
                    {member.status !== "active" ? ` · ${member.status}` : ""}
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-[#d6d4ce] bg-[#faf9f6] px-4 py-1.5 text-sm font-medium text-[#111111]">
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
