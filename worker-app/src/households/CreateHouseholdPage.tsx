import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppLock } from "../lock/AppLockContext";
import { ErrorBanner } from "../ui/ErrorBanner";
import { go } from "../lib/hashRoute";
import HouseholdForm from "./HouseholdForm";
import { createHousehold, type HouseholdCreate } from "./householdApi";
import { createHouseholdLocal } from "./localHouseholds";

export default function CreateHouseholdPage() {
  const { t } = useTranslation();
  const appLock = useAppLock();
  const repo = appLock?.repository ?? null;
  const syncNow = appLock?.syncNow;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function onSubmit(values: HouseholdCreate) {
    setSaving(true);
    setError(null);
    try {
      const created = repo
        ? await createHouseholdLocal(repo, values, { syncNow })
        : await createHousehold(values);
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
        className="min-h-11 rounded-full border border-[#d6d4ce] bg-white px-4 text-base font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
        onClick={() => go({ name: "tab", tab: "households" })}
      >
        {t("back")}
      </button>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("addHousehold")}</h1>
      {error ? (
        <div className="mt-4">
          <ErrorBanner error={error} />
        </div>
      ) : null}
      <HouseholdForm saving={saving} onSubmit={(values) => void onSubmit(values)} />
    </div>
  );
}
