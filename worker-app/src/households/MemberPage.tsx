import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAppLock } from "../lock/AppLockContext";
import { ErrorBanner } from "../ui/ErrorBanner";
import { SyncStatusBadge } from "../ui/SyncStatusBadge";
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
import {
  createPersonLocal,
  updatePersonLocal,
  type LocalPersonRead,
} from "./localHouseholds";

type ViewPerson = PersonRead | LocalPersonRead;

export default function MemberPage({
  householdId,
  personId,
}: {
  householdId: string;
  personId: string | null;
}) {
  const { t } = useTranslation();
  const appLock = useAppLock();
  const repo = appLock?.repository ?? null;
  const syncNow = appLock?.syncNow;
  const isNew = personId === null;
  const [person, setPerson] = useState<ViewPerson | null>(null);
  const [initial, setInitial] = useState<PersonFormValues | null>(isNew ? emptyForm() : null);
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (isNew || personId === null) {
      return;
    }
    setError(null);
    if (repo) {
      try {
        const local = await repo.getPerson(personId);
        if (local) {
          setPerson(local);
          let medicines: PersonFormValues["medicines"] = [];
          if (local.server_id) {
            try {
              const profile = await getHealthProfile(local.server_id);
              medicines = profile?.medicines ?? [];
            } catch {
              // Offline: allow viewing/editing local fields without health profile fetch.
            }
          }
          setInitial({
            full_name: local.full_name,
            date_of_birth: local.date_of_birth,
            sex: local.sex,
            relationship_to_head: local.relationship_to_head,
            blood_group: local.blood_group,
            notes_for_doctor: local.notes_for_doctor ?? "",
            medicines,
          });
          return;
        }
      } catch (caught) {
        setError(caught);
        return;
      }
    }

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
  }, [householdId, isNew, personId, repo]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(values: PersonFormValues) {
    setSaving(true);
    setError(null);
    try {
      const body = toPersonCreate(values);
      if (repo) {
        if (isNew) {
          await createPersonLocal(repo, householdId, body, { syncNow });
        } else if (personId) {
          await updatePersonLocal(repo, personId, body, { syncNow });
        } else {
          return;
        }
        go({ name: "household", householdId });
        return;
      }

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
      if (repo) {
        await repo.updatePersonStatus(personId, draft.status, draft.status_date, new Date().toISOString());
        if (person && "server_id" in person && person.server_id) {
          try {
            await changePersonStatus(person.server_id, draft.status, draft.status_date);
          } catch {
            // Keep local status update when offline.
          }
        }
      } else {
        await changePersonStatus(personId, draft.status, draft.status_date);
      }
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
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">
          {isNew ? t("addMember") : t("editMember")}
        </h1>
        {person && "sync_state" in person ? <SyncStatusBadge state={person.sync_state} /> : null}
      </div>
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
        <p role="status" className="mt-6 text-lg text-[#666562]">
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
