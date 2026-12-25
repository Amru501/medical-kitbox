import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import { go } from "../lib/hashRoute";
import { ageInYears } from "./age";
import HeadEmailSection from "./HeadEmailSection";
import {
  getHousehold,
  requestEmailVerification,
  setHouseholdHead,
  updatePerson,
  verifyPersonEmail,
  type HouseholdDetail,
  type PersonRead,
} from "./householdApi";

export default function HouseholdPage({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const [household, setHousehold] = useState<HouseholdDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [headError, setHeadError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setHousehold(await getHousehold(householdId));
    } catch (caught) {
      setError(caught);
    }
  }, [householdId]);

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

  const people = household?.people ?? [];
  const active = people.filter((person) => person.status === "active");
  const former = people.filter((person) => person.status !== "active");

  return (
    <div>
      <button
        type="button"
        className="min-h-12 text-lg font-semibold text-teal-900"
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
        <p role="status" className="mt-6 text-lg">
          {t("loadingHousehold")}
        </p>
      ) : null}
      {household ? (
        <>
          <h1 className="mt-3 text-3xl font-bold">{household.house_name}</h1>
          <dl className="mt-4 space-y-2 text-lg text-slate-700">
            <div>
              <dt className="font-medium text-slate-900">{t("buildingNumber")}</dt>
              <dd>{household.building_number}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-900">{t("villageOrWard")}</dt>
              <dd>{household.village_or_ward}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-900">{t("consentStatus")}</dt>
              <dd>{household.consent_recorded_at ? t("consentOnRecord") : t("consentNotOnRecord")}</dd>
            </div>
          </dl>
          <button
            type="button"
            className="mt-5 min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
            onClick={() => go({ name: "visit-new", householdId })}
          >
            {t("visit.start")}
          </button>
          <button
            type="button"
            className="mt-5 min-h-16 w-full rounded-md border border-teal-800 text-lg font-semibold text-teal-800"
            onClick={() => go({ name: "consent", householdId })}
          >
            {t("recordConsent")}
          </button>
          <h2 className="mt-8 text-2xl font-semibold">{t("members")}</h2>
          <button
            type="button"
            className="mt-3 min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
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
  people: PersonRead[];
  householdId: string;
  headPersonId: string | null;
}) {
  const { t } = useTranslation();
  return (
    <section className="mt-6">
      <h3 className="text-xl font-semibold">{heading}</h3>
      {people.length === 0 ? <p className="mt-2 text-lg text-slate-600">{empty}</p> : null}
      <ul className="mt-3 space-y-3">
        {people.map((person) => (
          <li key={person.id}>
            <button
              type="button"
              className="min-h-16 w-full rounded-md border border-slate-300 bg-white px-4 py-3 text-left text-lg"
              onClick={() => go({ name: "member", householdId, personId: person.id })}
            >
              <span className="block font-semibold">{person.full_name}</span>
              <span className="block text-slate-700">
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
