import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { HouseholdCreate } from "./householdApi";

export type HouseholdFormErrors = {
  house_name?: string;
  building_number?: string;
  village_or_ward?: string;
};

export function validateHouseholdForm(values: HouseholdCreate): HouseholdFormErrors {
  const errors: HouseholdFormErrors = {};
  if (values.house_name.trim().length < 1) {
    errors.house_name = "required";
  } else if (values.house_name.trim().length > 200) {
    errors.house_name = "tooLong";
  }
  if (values.building_number.trim().length < 1) {
    errors.building_number = "required";
  } else if (values.building_number.trim().length > 100) {
    errors.building_number = "tooLong";
  }
  if (values.village_or_ward.trim().length < 1) {
    errors.village_or_ward = "required";
  } else if (values.village_or_ward.trim().length > 200) {
    errors.village_or_ward = "tooLong";
  }
  return errors;
}

export default function HouseholdForm({
  saving,
  onSubmit,
}: {
  saving: boolean;
  onSubmit: (values: HouseholdCreate) => void;
}) {
  const { t } = useTranslation();
  const [houseName, setHouseName] = useState("");
  const [buildingNumber, setBuildingNumber] = useState("");
  const [villageOrWard, setVillageOrWard] = useState("");
  const [errors, setErrors] = useState<HouseholdFormErrors>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: HouseholdCreate = {
      house_name: houseName.trim(),
      building_number: buildingNumber.trim(),
      village_or_ward: villageOrWard.trim(),
    };
    const nextErrors = validateHouseholdForm(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    onSubmit(values);
  }

  return (
    <form className="mt-6 space-y-5" onSubmit={submit} noValidate>
      <Field
        id="house-name"
        label={t("houseName")}
        value={houseName}
        onChange={setHouseName}
        error={errors.house_name ? t(`fieldError.${errors.house_name}`) : undefined}
      />
      <Field
        id="building-number"
        label={t("buildingNumber")}
        value={buildingNumber}
        onChange={setBuildingNumber}
        error={errors.building_number ? t(`fieldError.${errors.building_number}`) : undefined}
      />
      <Field
        id="village-or-ward"
        label={t("villageOrWard")}
        value={villageOrWard}
        onChange={setVillageOrWard}
        error={errors.village_or_ward ? t(`fieldError.${errors.village_or_ward}`) : undefined}
      />
      <button
        type="submit"
        disabled={saving}
        className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white disabled:opacity-60"
      >
        {saving ? t("saving") : t("saveHousehold")}
      </button>
    </form>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-lg font-medium">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 min-h-12 w-full rounded-md border border-slate-300 bg-white px-3 text-lg"
      />
      {error ? (
        <p className="mt-1 text-base text-red-800" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
