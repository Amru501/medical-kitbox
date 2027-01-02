import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { VisitRecord } from "../db/repository";
import { useAppLock } from "../lock/AppLockContext";
import { ErrorBanner } from "../ui/ErrorBanner";
import { SyncStatusBadge } from "../ui/SyncStatusBadge";
import { go } from "../lib/hashRoute";
import { ageInYears } from "./age";
import HeadEmailSection from "./HeadEmailSection";
import HouseholdForm from "./HouseholdForm";
import {
  getHousehold,
  requestEmailVerification,
  setHouseholdHead,
  updatePerson,
  verifyPersonEmail,
  type HouseholdCreate,
  type HouseholdDetail,
  type PersonRead,
} from "./householdApi";
import {
  cacheServerHouseholdDetail,
  getLocalHouseholdDetail,
  updateHouseholdLocal,
  type LocalHouseholdDetail,
  type LocalPersonRead,
} from "./localHouseholds";

type ViewHousehold = HouseholdDetail | LocalHouseholdDetail;
type ViewPerson = PersonRead | LocalPersonRead;

export default function HouseholdPage({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const appLock = useAppLock();
  const repo = appLock?.repository ?? null;
  const syncNow = appLock?.syncNow;
  const [household, setHousehold] = useState<ViewHousehold | null>(null);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [headError, setHeadError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    if (!repo) {
      try {
        setHousehold(await getHousehold(householdId));
      } catch (caught) {
        setError(caught);
      }
      return;
    }

    try {
      const local = await getLocalHouseholdDetail(repo, householdId);
      if (local) setHousehold(local);
      if (repo.listVisitsByHousehold) {
        setVisits(await repo.listVisitsByHousehold(householdId));
      }

      // Best-effort refresh using server_id when mapped, without overwriting unsynced local edits.
      const lookupId = local?.server_id ?? householdId;
      try {
        if (syncNow) await syncNow();
        const remote = await getHousehold(lookupId);
        await cacheServerHouseholdDetail(repo, remote);
        const refreshed = await getLocalHouseholdDetail(repo, householdId);
        if (refreshed) setHousehold(refreshed);
        if (repo.listVisitsByHousehold) {
          setVisits(await repo.listVisitsByHousehold(householdId));
        }
      } catch {
        if (!local) throw new Error("household_not_found");
      }
    } catch (caught) {
      setError(caught);
    }
  }, [householdId, repo, syncNow]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runHeadAction(work: () => Promise<void>) {
    setBusy(true);
    setHeadError(null);
    try {
      await work();
      await load();
    } catch (caught) {
      setHeadError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function saveHouseholdEdit(values: HouseholdCreate) {
    if (!repo) return;
    setSavingEdit(true);
    setError(null);
    try {
      await updateHouseholdLocal(repo, householdId, values, { syncNow });
      setEditing(false);
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setSavingEdit(false);
    }
  }

  const people = household?.people ?? [];
  const active = people.filter((person) => person.status === "active");
  const former = people.filter((person) => person.status !== "active");

  return (
    <div>
      <button
        type="button"
        className="min-h-11 rounded-full border border-[#d6d4ce] bg-white px-4 text-base font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        onClick={() => go({ name: "tab", tab: "households" })}
      >
        {t("back")}
      </button>
      {error ? (
        <div className="mt-4">
          <ErrorBanner
            error={error}
            onRetry={() => {
              void load();
            }}
          />
        </div>
      ) : null}
      {household === null && error === null ? (
        <p role="status" className="mt-6 text-lg text-[#666562]">
          {t("loadingHousehold")}
        </p>
      ) : null}
      {household ? (
        <>
          <div className="mt-5 rounded-2xl border border-[#e6e4df] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{household.house_name}</h1>
              {"sync_state" in household ? <SyncStatusBadge state={household.sync_state} /> : null}
            </div>
            <dl className="mt-4 space-y-3 text-base text-[#666562]">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">{t("buildingNumber")}</dt>
                <dd className="mt-0.5 text-lg text-[#0a0a0a]">{household.building_number}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">{t("villageOrWard")}</dt>
                <dd className="mt-0.5 text-lg text-[#0a0a0a]">{household.village_or_ward}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-[#666562]">{t("consentStatus")}</dt>
                <dd className="mt-0.5 text-lg text-[#0a0a0a]">
                  {household.consent_recorded_at ? t("consentOnRecord") : t("consentNotOnRecord")}
                </dd>
              </div>
            </dl>
          </div>
          <div className="mt-5 space-y-3">
            <button
              type="button"
              className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626]"
              onClick={() => go({ name: "visit-new", householdId })}
            >
              {t("visit.start")}
            </button>
            {repo ? (
              <button
                type="button"
                className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
                onClick={() => setEditing((current) => !current)}
              >
                {editing ? t("cancel") : t("editHousehold")}
              </button>
            ) : null}
            <button
              type="button"
              className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
              onClick={() => go({ name: "consent", householdId })}
            >
              {t("recordConsent")}
            </button>
          </div>
          {editing && repo ? (
            <section className="mt-5 rounded-2xl border border-[#e6e4df] bg-white p-5">
              <h2 className="text-xl font-semibold tracking-tight text-[#0a0a0a]">{t("editHousehold")}</h2>
              <HouseholdForm
                initial={{
                  house_name: household.house_name,
                  building_number: household.building_number,
                  village_or_ward: household.village_or_ward,
                }}
                saving={savingEdit}
                onSubmit={(values) => {
                  void saveHouseholdEdit(values);
                }}
              />
            </section>
          ) : null}
          <h2 className="mt-8 text-2xl font-semibold tracking-tight text-[#0a0a0a]">{t("members")}</h2>
          <button
            type="button"
            className="mt-3 min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626]"
            onClick={() => go({ name: "member-new", householdId })}
          >
            {t("addMember")}
          </button>
          <MemberList
            heading={t("activeMembers")}
            empty={t("noActiveMembers")}
            people={active}
            householdId={householdId}
            headPersonId={household.head_person_id}
          />
          <MemberList
            heading={t("formerMembers")}
            empty={t("noFormerMembers")}
            people={former}
            householdId={householdId}
            headPersonId={household.head_person_id}
          />
          {visits.length > 0 ? (
            <section className="mt-8">
              <h2 className="text-2xl font-semibold tracking-tight text-[#0a0a0a]">{t("visits")}</h2>
              <ul className="mt-3 space-y-3">
                {visits.map((visit) => (
                  <li
                    key={visit.id}
                    className="rounded-2xl border border-[#e6e4df] bg-white px-5 py-4 text-lg"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0a0a0a] tabular-nums">
                        {new Date(visit.visited_at).toLocaleString()}
                      </span>
                      <SyncStatusBadge state={visit.sync_state} />
                    </span>
                    {visit.notes ? (
                      <span className="mt-1 block text-base text-[#666562]">{visit.notes}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <HeadEmailSection
            key={household.updated_at}
            household={household}
            people={people}
            busy={busy}
            error={headError}
            onSaveEmail={(personId, email) => {
              void runHeadAction(async () => {
                await updatePerson(personId, { email });
              });
            }}
            onRequestCode={(personId) => {
              void runHeadAction(async () => {
                await requestEmailVerification(personId);
              });
            }}
            onVerify={(personId, code) => {
              void runHeadAction(async () => {
                await verifyPersonEmail(personId, code);
              });
            }}
            onSetHead={(personId) => {
              void runHeadAction(async () => {
                await setHouseholdHead(householdId, personId);
              });
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function MemberList({
  heading,
  empty,
  people,
  householdId,
  headPersonId,
}: {
  heading: string;
  empty: string;
  people: ViewPerson[];
  householdId: string;
  headPersonId: string | null;
}) {
  const { t } = useTranslation();
  return (
    <section className="mt-6">
      <h3 className="text-lg font-semibold tracking-tight text-[#0a0a0a]">{heading}</h3>
      {people.length === 0 ? <p className="mt-2 text-base text-[#666562]">{empty}</p> : null}
      <ul className="mt-3 space-y-3">
        {people.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              className="min-h-16 w-full rounded-2xl border border-[#e6e4df] bg-white px-5 py-4 text-left text-lg transition hover:border-[#c8c5be] hover:bg-[#fdfcfa]"
              onClick={() => go({ name: "member", householdId, personId: person.id })}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0a0a0a]">{person.full_name}</span>
                {"sync_state" in person ? <SyncStatusBadge state={person.sync_state} /> : null}
              </span>
              <span className="mt-0.5 block text-base text-[#666562]">
                {t("ageYears", { count: ageInYears(person.date_of_birth) })} · {t(`personStatus.${person.status}`)}
                {headPersonId === person.id ? ` · ${t("isHouseholdHead")}` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
