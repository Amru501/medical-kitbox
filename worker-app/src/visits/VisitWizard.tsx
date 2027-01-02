import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError, NetworkError } from "../api/errors";
import { getHousehold } from "../households/householdApi";
import { getLocalHouseholdDetail } from "../households/localHouseholds";
import { go } from "../lib/hashRoute";
import { useAppLock } from "../lock/AppLockContext";
import { ErrorBanner } from "../ui/ErrorBanner";
import { clinicalPolicy, isUrgent, muacEligible, policyReady, readingTypes, type Person, type ReadingType } from "./clinicalPolicy";
import { newSaveProgress, prepareVisit, saveVisit, VisitValidationError, type PreparedVisit } from "./saveVisit";
import { saveVisitLocal } from "./saveVisitLocal";
import { emptyEncounter, type EncounterDraft, type ExistingEvent, type GlucoseContext, type NewMember, type VisitDraft } from "./types";
import { readingKey, validateVisit, type ReadingErrors } from "./visitValidation";

const inputClass = "mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg text-[#0a0a0a]";
const buttonClass = "min-h-14 rounded-full bg-[#0a0a0a] px-6 text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-50";
const secondaryClass = "min-h-14 rounded-full border border-[#d6d4ce] bg-white px-6 text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee]";
const today = () => new Date().toISOString().slice(0, 10);
const uuid = () => crypto.randomUUID();
const localDateTime = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function Field({ label, children, error }: { label: string; children: ReactNode; error?: string }) {
  return <div className="space-y-1"><label className="block text-lg font-medium">{label}{children}</label>
    {error ? <p role="alert" className="text-red-800">{error}</p> : null}</div>;
}

export default function VisitWizard({ householdId }: { householdId: string }) {
  const { t } = useTranslation();
  const appLock = useAppLock();
  const repo = appLock?.repository ?? null;
  const syncNow = appLock?.syncNow;
  const [draft, setDraft] = useState<VisitDraft | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [stage, setStage] = useState<"select" | "details" | "review" | "done">("select");
  const [fields, setFields] = useState<ReadingErrors>({});
  const [prepared, setPrepared] = useState<PreparedVisit | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [recoveryId, setRecoveryId] = useState("");
  const progress = useRef(newSaveProgress());
  const [, redraw] = useState(0);

  async function load() {
    setLoadError(null);
    try {
      if (repo) {
        const local = await getLocalHouseholdDetail(repo, householdId);
        if (local) {
          setDraft({ householdId, people: local.people.filter(p => p.status === "active"), presentIds: [],
            newMembers: [], events: [], encounters: {}, visitedAt: new Date().toISOString() });
          return;
        }
      }
      const household = await getHousehold(householdId);
      setDraft({ householdId, people: household.people.filter(p => p.status === "active"), presentIds: [],
        newMembers: [], events: [], encounters: {}, visitedAt: new Date().toISOString() });
    } catch (error) { setLoadError(error); }
  }
  useEffect(() => { void load(); }, [householdId, repo]);

  if (!draft) return loadError
    ? <ErrorBanner error={loadError} onRetry={() => void load()} />
    : <p role="status">{t("loadingHousehold")}</p>;

  const locked = Boolean(progress.current.visitId || Object.keys(progress.current.people).length || progress.current.uncertain);
  const nameFor = (id: string) => draft.people.find(p => p.id === id)?.full_name ??
    draft.newMembers.find(p => p.localId === id)?.person.full_name ?? t("visit.member");
  const updateEncounter = (id: string, update: Partial<EncounterDraft>) => {
    setDraft(current => current && ({ ...current, encounters: {
      ...current.encounters, [id]: { ...(current.encounters[id] ?? emptyEncounter()), ...update },
    } }));
  };
  const review = () => {
    const errors = validateVisit(draft);
    setFields(errors);
    if (Object.keys(errors).length) return;
    setPrepared(prepareVisit(draft));
    setSaveError(null);
    setStage("review");
  };
  async function save() {
    if (!prepared || busy || progress.current.uncertain) return;
    setBusy(true);
    setSaveError(null);
    try {
      if (repo) {
        await saveVisitLocal(repo, prepared, { syncNow });
      } else {
        await saveVisit(prepared, progress.current);
      }
      setStage("done");
    } catch (error) {
      if (error instanceof VisitValidationError) {
        setFields(error.fields);
        setStage("details");
      } else setSaveError(error);
    } finally { setBusy(false); redraw(n => n + 1); }
  }
  const uncertain = progress.current.uncertain;
  function resolveUncertain(existingId?: string) {
    if (uncertain?.startsWith("member:") && existingId) progress.current.people[uncertain.slice(7)] = existingId;
    if (uncertain === "visit" && existingId) progress.current.visitId = existingId;
    if (uncertain === "encounters" && existingId) {
      progress.current.complete = true;
      setStage("done");
    }
    progress.current.uncertain = null;
    setRecoveryId("");
    setSaveError(null);
    redraw(n => n + 1);
  }

  return <div className="space-y-5">
    {stage === "select" ? <>
      <button className={secondaryClass} onClick={() => go({ name: "household", householdId })}>{t("back")}</button>
      <h1 className="text-3xl font-bold">{t("visit.start")}</h1>
      <Selection draft={draft} onChange={setDraft} />
      <button className={buttonClass + " w-full"} disabled={!draft.presentIds.length && !draft.events.length && !draft.newMembers.length}
        onClick={() => setStage("details")}>{t("continue")}</button>
    </> : null}
    {stage === "details" ? <>
      <h1 className="text-3xl font-bold">{t("visit.encounters")}</h1>
      {draft.presentIds.length === 0 ? <p>{t("visit.noPresent")}</p> : null}
      {draft.presentIds.map(id => {
        const person = draft.people.find(p => p.id === id) ?? draft.newMembers.find(p => p.localId === id)?.person;
        const entry = draft.encounters[id] ?? emptyEncounter();
        const types = readingTypes.filter(type => type !== "muac" ||
          (person && muacEligible(person, new Date(draft.visitedAt))));
        return <EncounterForm key={id} name={nameFor(id)} personId={id} entry={entry} types={types}
          errors={fields} onChange={update => {
            setFields(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(id + ":"))));
            updateEncounter(id, update);
          }} />;
      })}
      {!locked ? <button className={secondaryClass} onClick={() => setStage("select")}>{t("back")}</button> : null}
      <button className={buttonClass + " w-full"} onClick={review}>{t("visit.review")}</button>
    </> : null}
    {stage === "review" && prepared ? <>
      <h1 className="text-3xl font-bold">{t("visit.review")}</h1>
      <ReadingSummary prepared={prepared} nameFor={nameFor} />
      {draft.events.length + draft.newMembers.length > 0 ? <section>
        <h2 className="text-xl font-semibold">{t("visit.changes")}</h2>
        <ul>{draft.events.map(e => <li key={e.personId}>{nameFor(e.personId)} · {t("visit.event." + e.eventType)} · {e.eventDate}</li>)}
          {draft.newMembers.map(m => <li key={m.localId}>{nameFor(m.localId)} · {t("visit.event." + m.eventType)} · {m.eventDate}</li>)}</ul>
      </section> : null}
      {saveError ? <p role="alert" className="rounded bg-red-50 p-4 text-red-800">
        {saveError instanceof NetworkError ? t("visit.networkError") :
          saveError instanceof ApiError ? t("visit.serverError", { status: saveError.status }) : t("visit.saveError")}
      </p> : null}
      {uncertain ? <section className="space-y-3 rounded bg-amber-50 p-4 text-amber-950">
        <p role="alert">{t("visit.uncertain")}</p>
        {(uncertain === "visit" || uncertain.startsWith("member:")) ? <>
          <Field label={t("visit.existingId")}><input className={inputClass} value={recoveryId}
            onChange={e => setRecoveryId(e.target.value.trim())} /></Field>
          <button className={secondaryClass} disabled={!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(recoveryId)}
            onClick={() => resolveUncertain(recoveryId)}>{t("visit.useExisting")}</button>
        </> : <button className={secondaryClass} onClick={() => resolveUncertain("confirmed")}>{t("visit.confirmSaved")}</button>}
        <button className={secondaryClass} onClick={() => resolveUncertain()}>{t("visit.checkedRetry")}</button>
      </section> : null}
      <div className="flex flex-wrap gap-3">
        <button className={secondaryClass} disabled={busy || Boolean(uncertain)} onClick={() => setStage("details")}>{t("visit.edit")}</button>
        <button className={buttonClass} disabled={busy || Boolean(uncertain)} onClick={() => void save()}>
          {busy ? t("saving") : saveError ? t("retry") : t("visit.save")}
        </button>
      </div>
    </> : null}
    {stage === "done" && prepared ? <>
      <h1 className="text-3xl font-bold">{t("visit.saved")}</h1>
      <ReadingSummary prepared={prepared} nameFor={nameFor} />
      <button className={buttonClass} onClick={() => go({ name: "household", householdId })}>{t("visit.returnHousehold")}</button>
    </> : null}
  </div>;
}

function Selection({ draft, onChange }: { draft: VisitDraft; onChange: (draft: VisitDraft) => void }) {
  const { t } = useTranslation();
  const [editingNew, setEditingNew] = useState(false);
  const [eventPerson, setEventPerson] = useState("");
  const [eventType, setEventType] = useState<ExistingEvent["eventType"]>("death");
  const [eventDate, setEventDate] = useState(today);
  const toggle = (id: string) => onChange({ ...draft, presentIds: draft.presentIds.includes(id)
    ? draft.presentIds.filter(p => p !== id) : [...draft.presentIds, id] });
  function addEvent(event: FormEvent) {
    event.preventDefault();
    if (!eventPerson || !eventDate || draft.events.some(e => e.personId === eventPerson)) return;
    onChange({ ...draft, presentIds: draft.presentIds.filter(id => id !== eventPerson),
      events: [...draft.events, { personId: eventPerson, eventType, eventDate }] });
    setEventPerson("");
  }
  return <>
    <fieldset className="space-y-3"><legend className="text-xl font-semibold">{t("visit.present")}</legend>
      {draft.people.map(person => <label key={person.id} className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#e6e4df] bg-white px-4 text-lg">
        <input className="h-6 w-6" type="checkbox" checked={draft.presentIds.includes(person.id)}
          disabled={draft.events.some(e => e.personId === person.id)} onChange={() => toggle(person.id)} />
        {person.full_name}</label>)}
      {draft.newMembers.map(member => <label key={member.localId} className="flex min-h-14 items-center gap-3">
        <input className="h-6 w-6" type="checkbox" checked={draft.presentIds.includes(member.localId)}
          onChange={() => toggle(member.localId)} />{member.person.full_name}</label>)}
    </fieldset>
    <section className="space-y-3"><h2 className="text-xl font-semibold">{t("visit.changes")}</h2>
      <form className="space-y-3" onSubmit={addEvent}>
        <Field label={t("visit.member")}><select required className={inputClass} value={eventPerson}
          onChange={e => setEventPerson(e.target.value)}><option value="">{t("choose")}</option>
          {draft.people.filter(p => !draft.events.some(e => e.personId === p.id)).map(p =>
            <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
        <Field label={t("visit.changeType")}><select className={inputClass} value={eventType}
          onChange={e => setEventType(e.target.value as ExistingEvent["eventType"])}>
          {(["death", "moved"] as const).map(e => <option key={e} value={e}>{t("visit.event." + e)}</option>)}
        </select></Field>
        <Field label={t("visit.eventDate")}><input required type="date" max={today()} className={inputClass}
          value={eventDate} onChange={e => setEventDate(e.target.value)} /></Field>
        <button className={secondaryClass} disabled={!eventPerson}>{t("visit.addChange")}</button>
      </form>
      <button className={secondaryClass} onClick={() => setEditingNew(!editingNew)}>{t("visit.addMemberChange")}</button>
      {editingNew ? <NewMemberEditor onAdd={member => {
        onChange({ ...draft, newMembers: [...draft.newMembers, member],
          presentIds: member.present ? [...draft.presentIds, member.localId] : draft.presentIds });
        setEditingNew(false);
      }} /> : null}
      <ul className="space-y-2">{draft.events.map(e => <li key={e.personId} className="flex flex-wrap items-center gap-2">
        {draft.people.find(p => p.id === e.personId)?.full_name} · {t("visit.event." + e.eventType)} · {e.eventDate}
        <button className={secondaryClass} onClick={() => onChange({ ...draft, events: draft.events.filter(x => x !== e) })}>{t("visit.remove")}</button>
      </li>)}
      {draft.newMembers.map(m => <li key={m.localId} className="flex flex-wrap items-center gap-2">
        {m.person.full_name} · {t("visit.event." + m.eventType)} · {m.eventDate}
        <button className={secondaryClass} onClick={() => onChange({ ...draft,
          newMembers: draft.newMembers.filter(x => x !== m), presentIds: draft.presentIds.filter(x => x !== m.localId) })}>{t("visit.remove")}</button>
      </li>)}</ul>
    </section>
  </>;
}

function NewMemberEditor({ onAdd }: { onAdd: (member: NewMember) => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [sex, setSex] = useState("");
  const [relationship, setRelationship] = useState("");
  const [blood, setBlood] = useState("unknown");
  const [kind, setKind] = useState<NewMember["eventType"]>("new_member");
  const [date, setDate] = useState(today);
  const [present, setPresent] = useState(false);
  return <form className="space-y-3 rounded-2xl border border-[#e6e4df] bg-white p-5" onSubmit={e => {
    e.preventDefault();
    if (!name.trim() || !relationship.trim() || !dob || !sex || !date) return;
    onAdd({ localId: uuid(), person: { full_name: name.trim(), date_of_birth: dob, sex,
      relationship_to_head: relationship.trim(), blood_group: blood }, eventType: kind, eventDate: date, present });
  }}>
    <Field label={t("visit.changeType")}><select className={inputClass} value={kind}
      onChange={e => setKind(e.target.value as NewMember["eventType"])}>
      <option value="new_member">{t("visit.event.new_member")}</option><option value="birth">{t("visit.event.birth")}</option>
    </select></Field>
    <Field label={t("fullName")}><input required maxLength={200} className={inputClass} value={name} onChange={e => setName(e.target.value)} /></Field>
    <Field label={t("dateOfBirth")}><input required type="date" max={today()} className={inputClass} value={dob} onChange={e => setDob(e.target.value)} /></Field>
    <Field label={t("sex")}><select required className={inputClass} value={sex} onChange={e => setSex(e.target.value)}>
      <option value="">{t("choose")}</option>{["female", "male", "unspecified"].map(x => <option key={x} value={x}>{t("sexOption." + x)}</option>)}
    </select></Field>
    <Field label={t("relationshipToHead")}><input required maxLength={100} className={inputClass} value={relationship}
      onChange={e => setRelationship(e.target.value)} /></Field>
    <Field label={t("bloodGroup")}><select className={inputClass} value={blood} onChange={e => setBlood(e.target.value)}>
      {["unknown", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(x => <option key={x} value={x}>{x === "unknown" ? t("bloodUnknown") : x}</option>)}
    </select></Field>
    <Field label={t("visit.eventDate")}><input required type="date" max={today()} className={inputClass} value={date} onChange={e => setDate(e.target.value)} /></Field>
    <label className="flex min-h-14 items-center gap-3"><input type="checkbox" className="h-6 w-6" checked={present}
      onChange={e => setPresent(e.target.checked)} />{t("visit.presentChoice")}</label>
    <button className={buttonClass}>{t("visit.addChange")}</button>
  </form>;
}

function EncounterForm({ name, personId, entry, types, errors, onChange }: {
  name: string; personId: string; entry: EncounterDraft; types: ReadingType[]; errors: ReadingErrors;
  onChange: (update: Partial<EncounterDraft>) => void;
}) {
  const { t } = useTranslation();
  function reading(type: ReadingType, value: string, context = entry.readings[type]?.context ?? "") {
    onChange({ readings: { ...entry.readings, [type]: {
      value, context, measuredAt: entry.readings[type]?.measuredAt || localDateTime(),
    } } });
  }
  return <section className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-5">
    <h2 className="text-2xl font-semibold">{name}</h2>
    {types.map(type => {
      const rule = clinicalPolicy.readings[type];
      const value = entry.readings[type]?.value ?? "";
      const key = readingKey(personId, type);
      return <div key={type} className="space-y-2">
        <Field label={t("visit.reading." + type) + " · " + (rule.unit ?? t("visit.unitPending"))}
          error={errors[key] ? t("visit.validation." + errors[key]) : undefined}>
          <input type="number" step="any" inputMode="decimal" className={inputClass} disabled={!policyReady(rule)}
            value={value} onChange={e => reading(type, e.target.value)} />
        </Field>
        {!policyReady(rule) ? <p className="text-slate-600">{t("visit.policyPending")}</p> : null}
        {value ? <Field label={t("visit.measuredAt")}>
          <input type="datetime-local" className={inputClass} value={entry.readings[type]?.measuredAt ?? ""}
            onChange={e => onChange({ readings: { ...entry.readings, [type]: {
              value, context: entry.readings[type]?.context ?? "", measuredAt: e.target.value,
            } } })} />
        </Field> : null}
        {type === "glucose" && value ? <Field label={t("visit.glucoseContext")}>
          <select className={inputClass} value={entry.readings[type]?.context ?? ""}
            onChange={e => reading(type, value, e.target.value as GlucoseContext | "")}>
            <option value="">{t("choose")}</option>
            {(["fasting", "random", "post_meal"] as const).map(x => <option key={x} value={x}>{t("visit.context." + x)}</option>)}
          </select></Field> : null}
        {value && isUrgent(type, Number(value)) ? <p role="alert" className="rounded bg-amber-50 p-3 text-amber-950">{t("visit.urgent")}</p> : null}
      </div>;
    })}
    <Field label={t("visit.symptoms")}><textarea className={inputClass} value={entry.symptoms} onChange={e => onChange({ symptoms: e.target.value })} /></Field>
    <Field label={t("visit.medicines")}><textarea className={inputClass} value={entry.medicineChanges} onChange={e => onChange({ medicineChanges: e.target.value })} /></Field>
    <label className="flex min-h-14 items-center gap-3 text-lg"><input className="h-6 w-6" type="checkbox"
      checked={entry.referral} onChange={e => onChange({ referral: e.target.checked })} />{t("visit.referral")}</label>
    <Field label={t("visit.followUp")}><input type="date" className={inputClass} value={entry.followUp}
      onChange={e => onChange({ followUp: e.target.value })} /></Field>
  </section>;
}

function ReadingSummary({ prepared, nameFor }: { prepared: PreparedVisit; nameFor: (id: string) => string }) {
  const { t } = useTranslation();
  return <div className="space-y-4">{prepared.encounters.map(encounter => <section key={encounter.person_id} className="rounded-2xl border border-[#e6e4df] bg-white p-5">
    <h2 className="text-xl font-semibold">{nameFor(encounter.person_id)}</h2>
    {encounter.observations?.length ? <ul>{encounter.observations.map(obs => <li key={obs.client_id} className="mt-2">
      {t("visit.reading." + obs.type)} · {"value" in obs ? obs.value : ""} {obs.unit} · {new Date(obs.measured_at).toLocaleString()}
      {obs.type === "glucose" ? " · " + t("visit.context." + obs.glucose_context) : ""}
    </li>)}</ul> : <p>{t("visit.noReadings")}</p>}
    {prepared.draft.encounters[encounter.person_id]?.symptoms ? <p className="mt-2">{t("visit.symptoms")}: {prepared.draft.encounters[encounter.person_id].symptoms}</p> : null}
    {prepared.draft.encounters[encounter.person_id]?.medicineChanges ? <p>{t("visit.medicines")}: {prepared.draft.encounters[encounter.person_id].medicineChanges}</p> : null}
    {encounter.referral_flag ? <p>{t("visit.referral")}</p> : null}
    {encounter.follow_up_date ? <p>{t("visit.followUp")}: {encounter.follow_up_date}</p> : null}
  </section>)}</div>;
}

