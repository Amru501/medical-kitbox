import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import { go } from "../lib/hashRoute";
import HouseholdForm from "./HouseholdForm";
import { createHousehold, type HouseholdCreate } from "./householdApi";

export default function CreateHouseholdPage() {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function onSubmit(values: HouseholdCreate) {
    setSaving(true);
    setError(null);
    try {
      const created = await createHousehold(values);
      go({ name: "household", householdId: created.id });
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
        className="min-h-12 text-lg font-semibold text-teal-900"
        onClick={() => go({ name: "tab", tab: "households" })}
      >
        {t("back")}
      </button>
      <h1 className="mt-3 text-3xl font-bold">{t("addHousehold")}</h1>
      {error ? (
        <div className="mt-4">
          <ErrorBanner error={error} />
        </div>
      ) : null}
      <HouseholdForm saving={saving} onSubmit={(values) => void onSubmit(values)} />
    </div>
  );
}
