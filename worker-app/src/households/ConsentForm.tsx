import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PersonRead } from "./householdApi";

export type ConsentFormValues = {
  consent_given: boolean;
  adult_visibility: { person_id: string; visible_to_head: boolean }[];
};

export function validateConsentForm(consentChosen: boolean | null): { consent?: string } {
  if (consentChosen === null) {
    return { consent: "required" };
  }
  return {};
}

export default function ConsentForm({
  people,
  initialConsentGiven,
  saving,
  onSubmit,
}: {
  people: PersonRead[];
  initialConsentGiven: boolean;
  saving: boolean;
  onSubmit: (values: ConsentFormValues) => void;
}) {
  const { t } = useTranslation();
  const [consentGiven, setConsentGiven] = useState<boolean | null>(initialConsentGiven ? true : null);
  const [visibility, setVisibility] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(people.map((person) => [person.id, person.visible_to_head])),
  );
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validateConsentForm(consentGiven);
    if (next.consent) {
      setError(next.consent);
      return;
    }
    setError(null);
    const given = consentGiven === true;
    onSubmit({
      consent_given: given,
      adult_visibility: people.map((person) => ({
        person_id: person.id,
        visible_to_head: given ? Boolean(visibility[person.id]) : false,
      })),
    });
  }

  return (
    <form className="mt-6 space-y-6" onSubmit={submit} noValidate>
      <p className="text-lg text-slate-700">{t("consentExplanation")}</p>
      <fieldset className="space-y-3">
        <legend className="text-lg font-medium">{t("householdConsent")}</legend>
        <label className="flex min-h-16 items-center gap-3 text-lg">
          <input
            type="radio"
            name="consent"
            checked={consentGiven === true}
            onChange={() => setConsentGiven(true)}
            className="size-6"
          />
          {t("consentGiven")}
        </label>
        <label className="flex min-h-16 items-center gap-3 text-lg">
          <input
            type="radio"
            name="consent"
            checked={consentGiven === false}
            onChange={() => setConsentGiven(false)}
            className="size-6"
          />
          {t("consentNotGiven")}
        </label>
        {error ? (
          <p role="alert" className="text-base text-red-800">
            {t(`fieldError.${error}`)}
          </p>
        ) : null}
      </fieldset>
      {consentGiven === true ? (
        <fieldset className="space-y-4">
          <legend className="text-lg font-medium">{t("visibleToHeadLegend")}</legend>
          <p className="text-base text-slate-700">{t("visibleToHeadExplanation")}</p>
          {people.length === 0 ? <p className="text-lg text-slate-600">{t("noMembersForConsent")}</p> : null}
          {people.map((person) => (
            <label key={person.id} className="flex min-h-16 items-center gap-3 text-lg">
              <input
                type="checkbox"
                className="size-6"
                checked={Boolean(visibility[person.id])}
                onChange={(event) =>
                  setVisibility({ ...visibility, [person.id]: event.target.checked })
                }
              />
              {t("visibleToHeadChoice")}
              <span className="sr-only">{person.full_name}</span>
              <span aria-hidden="true">{person.full_name}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <button
        type="submit"
        disabled={saving}
        className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
      >
        {saving ? t("saving") : t("saveConsent")}
      </button>
    </form>
  );
}
