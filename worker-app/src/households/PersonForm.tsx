import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MedicineEntry, PersonCreate } from "./householdApi";

export type PersonFormValues = {
  full_name: string;
  date_of_birth: string;
  sex: string;
  relationship_to_head: string;
  blood_group: string;
  notes_for_doctor: string;
  medicines: MedicineEntry[];
};

export type PersonFormErrors = Partial<Record<keyof PersonFormValues | "medicines", string>>;

const SEX_OPTIONS = ["female", "male", "unspecified"] as const;
const BLOOD_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "unknown"] as const;

export function validatePersonForm(values: PersonFormValues, today = new Date()): PersonFormErrors {
  const errors: PersonFormErrors = {};
  if (values.full_name.trim().length < 1) {
    errors.full_name = "required";
  } else if (values.full_name.trim().length > 200) {
    errors.full_name = "tooLong";
  }
  if (values.date_of_birth.trim().length < 1) {
    errors.date_of_birth = "required";
  } else if (values.date_of_birth > toIsoDate(today)) {
    errors.date_of_birth = "futureDate";
  }
  if (values.sex.trim().length < 1) {
    errors.sex = "required";
  }
  if (values.relationship_to_head.trim().length < 1) {
    errors.relationship_to_head = "required";
  } else if (values.relationship_to_head.trim().length > 100) {
    errors.relationship_to_head = "tooLong";
  }
  if (values.blood_group.trim().length < 1) {
    errors.blood_group = "required";
  }
  for (const row of values.medicines) {
    if (!row.name.trim() || !row.dose_as_told.trim() || !row.start_date) {
      errors.medicines = "medicineIncomplete";
      break;
    }
  }
  return errors;
}

export function toPersonCreate(values: PersonFormValues): PersonCreate {
  return {
    full_name: values.full_name.trim(),
    date_of_birth: values.date_of_birth,
    sex: values.sex,
    relationship_to_head: values.relationship_to_head.trim(),
    blood_group: values.blood_group,
    notes_for_doctor: values.notes_for_doctor.trim() === "" ? null : values.notes_for_doctor.trim(),
  };
}

function toIsoDate(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const emptyMedicine: MedicineEntry = { name: "", dose_as_told: "", start_date: "" };

export default function PersonForm({
  initial,
  saving,
  onSubmit,
}: {
  initial?: PersonFormValues;
  saving: boolean;
  onSubmit: (values: PersonFormValues) => void;
}) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState(initial?.full_name ?? "");
  const [dob, setDob] = useState(initial?.date_of_birth ?? "");
  const [sex, setSex] = useState(initial?.sex ?? "");
  const [relationship, setRelationship] = useState(initial?.relationship_to_head ?? "");
  const [bloodGroup, setBloodGroup] = useState(initial?.blood_group ?? "");
  const [notes, setNotes] = useState(initial?.notes_for_doctor ?? "");
  const [medicines, setMedicines] = useState<MedicineEntry[]>(initial?.medicines ?? []);
  const [errors, setErrors] = useState<PersonFormErrors>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values: PersonFormValues = {
      full_name: fullName,
      date_of_birth: dob,
      sex,
      relationship_to_head: relationship,
      blood_group: bloodGroup,
      notes_for_doctor: notes,
      medicines,
    };
    const nextErrors = validatePersonForm(values);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }
    onSubmit({
      ...values,
      full_name: fullName.trim(),
      relationship_to_head: relationship.trim(),
      notes_for_doctor: notes.trim(),
      medicines: medicines.map((row) => ({
        name: row.name.trim(),
        dose_as_told: row.dose_as_told.trim(),
        start_date: row.start_date,
      })),
    });
  }

  return (
    <form className="mt-6 space-y-5" onSubmit={submit} noValidate>
      <div>
        <label htmlFor="full-name" className="block text-lg font-medium">
          {t("fullName")}
        </label>
        <input
          id="full-name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        />
        {errors.full_name ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.full_name}`)}
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor="date-of-birth" className="block text-lg font-medium">
          {t("dateOfBirth")}
        </label>
        <input
          id="date-of-birth"
          type="date"
          value={dob}
          onChange={(event) => setDob(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        />
        {errors.date_of_birth ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.date_of_birth}`)}
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor="sex" className="block text-lg font-medium">
          {t("sex")}
        </label>
        <select
          id="sex"
          value={sex}
          onChange={(event) => setSex(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        >
          <option value="">{t("choose")}</option>
          {SEX_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {t(`sexOption.${option}`)}
            </option>
          ))}
        </select>
        {errors.sex ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.sex}`)}
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor="relationship" className="block text-lg font-medium">
          {t("relationshipToHead")}
        </label>
        <input
          id="relationship"
          value={relationship}
          onChange={(event) => setRelationship(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        />
        {errors.relationship_to_head ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.relationship_to_head}`)}
          </p>
        ) : null}
      </div>
      <div>
        <label htmlFor="blood-group" className="block text-lg font-medium">
          {t("bloodGroup")}
        </label>
        <select
          id="blood-group"
          value={bloodGroup}
          onChange={(event) => setBloodGroup(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        >
          <option value="">{t("choose")}</option>
          {BLOOD_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option === "unknown" ? t("bloodUnknown") : option}
            </option>
          ))}
        </select>
        {errors.blood_group ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.blood_group}`)}
          </p>
        ) : null}
      </div>
      <fieldset className="space-y-4">
        <legend className="text-lg font-medium">{t("medicines")}</legend>
        <p className="text-base text-slate-600">{t("medicinesHelp")}</p>
        {medicines.map((row, index) => (
          <div key={index} className="space-y-3 rounded-2xl border border-[#e6e4df] bg-white p-4">
            <label className="block text-base font-medium" htmlFor={`medicine-name-${index}`}>
              {t("medicineName")}
            </label>
            <input
              id={`medicine-name-${index}`}
              value={row.name}
              onChange={(event) => {
                const next = [...medicines];
                next[index] = { ...row, name: event.target.value };
                setMedicines(next);
              }}
          className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
            />
            <label className="block text-base font-medium" htmlFor={`medicine-dose-${index}`}>
              {t("medicineDose")}
            </label>
            <input
              id={`medicine-dose-${index}`}
              value={row.dose_as_told}
              onChange={(event) => {
                const next = [...medicines];
                next[index] = { ...row, dose_as_told: event.target.value };
                setMedicines(next);
              }}
          className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
            />
            <label className="block text-base font-medium" htmlFor={`medicine-start-${index}`}>
              {t("medicineStart")}
            </label>
            <input
              id={`medicine-start-${index}`}
              type="date"
              value={row.start_date}
              onChange={(event) => {
                const next = [...medicines];
                next[index] = { ...row, start_date: event.target.value };
                setMedicines(next);
              }}
          className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
            />
            <button
              type="button"
              className="min-h-12 w-full rounded-full border border-[#d6d4ce] bg-white text-base font-medium text-[#111111]"
              onClick={() => setMedicines(medicines.filter((_, itemIndex) => itemIndex !== index))}
            >
              {t("removeMedicine")}
            </button>
          </div>
        ))}
        {errors.medicines ? (
          <p role="alert" className="text-base text-red-800">
            {t(`fieldError.${errors.medicines}`)}
          </p>
        ) : null}
        <button
          type="button"
          className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
          onClick={() => setMedicines([...medicines, { ...emptyMedicine }])}
        >
          {t("addMedicine")}
        </button>
      </fieldset>
      <div>
        <label htmlFor="notes-for-doctor" className="block text-lg font-medium">
          {t("notesForDoctor")}
        </label>
        <textarea
          id="notes-for-doctor"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="mt-1.5 min-h-24 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 py-3 text-lg"
        />
      </div>
      <button
        type="submit"
        disabled={saving}
        className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
      >
        {saving ? t("saving") : t("saveMember")}
      </button>
    </form>
  );
}
