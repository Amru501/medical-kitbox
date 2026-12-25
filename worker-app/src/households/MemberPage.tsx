import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import { go } from "../lib/hashRoute";
import PersonForm, { toPersonCreate, type PersonFormValues } from "./PersonForm";
import PersonStatusForm, { type StatusDraft } from "./PersonStatusForm";
import {
  changePersonStatus,
  createPerson,
  getHealthProfile,
  getHousehold,
  profileWithMedicines,
  putHealthProfile,
  updatePerson,
  type PersonRead,
} from "./householdApi";

export default function MemberPage({
  householdId,
  personId,
}: {
  householdId: string;
  personId: string | null;
}) {
  const { t } = useTranslation();
  const isNew = personId === null;
  const [person, setPerson] = useState<PersonRead | null>(null);
  const [initial, setInitial] = useState<PersonFormValues | null>(isNew ? emptyForm() : null);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (isNew || personId === null) {
      return;
    }
    setError(null);
    try {
      const household = await getHousehold(householdId);
      const found = household.people.find((item) => item.id === personId) ?? null;
      if (found === null) {
        setPerson(null);
        setInitial(null);
        return;
      }
      const profile = await getHealthProfile(personId);
      setPerson(found);
      setInitial({
        full_name: found.full_name,
        date_of_birth: found.date_of_birth,
        sex: found.sex,
        relationship_to_head: found.relationship_to_head,
        blood_group: found.blood_group,
        notes_for_doctor: found.notes_for_doctor ?? "",
        medicines: profile?.medicines ?? [],
      });
    } catch (caught) {
      setError(caught);
    }
  }, [householdId, isNew, personId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(values: PersonFormValues) {
    setSaving(true);
    setError(null);
    try {
      const body = toPersonCreate(values);
      let saved: PersonRead;
      if (isNew) {
        saved = await createPerson(householdId, body);
      } else if (personId) {
        saved = await updatePerson(personId, body);
      } else {
        return;
      }
      if (values.medicines.length > 0) {
        const existing = await getHealthProfile(saved.id);
        await putHealthProfile(saved.id, profileWithMedicines(existing, values.medicines));
      } else {
        const existing = await getHealthProfile(saved.id);
        if (existing !== null) {
          await putHealthProfile(saved.id, profileWithMedicines(existing, []));
        }
      }
      go({ name: "household", householdId });
    } catch (caught) {
      setError(caught);
    } finally {
      setSaving(false);
    }
  }

  async function onStatus(draft: StatusDraft) {
    if (!personId) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await changePersonStatus(personId, draft.status, draft.status_date);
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
        className="min-h-12 text-lg font-semibold text-teal-900"
        onClick={() => go({ name: "household", householdId })}
      >
        {t("back")}
      </button>
      <h1 className="mt-3 text-3xl font-bold">{isNew ? t("addMember") : t("editMember")}</h1>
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
      {!isNew && initial === null && error === null ? (
        <p role="status" className="mt-6 text-lg">
          {t("loadingMember")}
        </p>
      ) : null}
      {initial ? (
        <PersonForm initial={initial} saving={saving} onSubmit={(values) => void save(values)} />
      ) : null}
      {!isNew && person?.status === "active" ? (
        <PersonStatusForm saving={saving} onConfirm={(draft) => void onStatus(draft)} />
      ) : null}
    </div>
  );
}

function emptyForm(): PersonFormValues {
  return {
    full_name: "",
    date_of_birth: "",
    sex: "",
    relationship_to_head: "",
    blood_group: "",
    notes_for_doctor: "",
    medicines: [],
  };
}
