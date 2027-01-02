import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import { go } from "../lib/hashRoute";
import ConsentForm, { type ConsentFormValues } from "./ConsentForm";
import { getHousehold, recordHouseholdConsent, type HouseholdDetail } from "./householdApi";

export default function ConsentPage({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const [household, setHousehold] = useState<HouseholdDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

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

  async function onSubmit(values: ConsentFormValues) {
    setSaving(true);
    setError(null);
    try {
      await recordHouseholdConsent(householdId, values.consent_given, values.adult_visibility);
      go({ name: "household", householdId });
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        className="min-h-11 rounded-full border border-[#d6d4ce] bg-white px-4 text-base font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        onClick={() => go({ name: "household", householdId })}
      >
        {t("back")}
      </button>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("recordConsent")}</h1>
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
        <ConsentForm
          people={household.people}
          initialConsentGiven={household.consent_recorded_at !== null}
          saving={saving}
          onSubmit={(values) => void onSubmit(values)}
        />
      ) : null}
    </div>
  );
}
