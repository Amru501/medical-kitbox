import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "../ui/ErrorBanner";
import type { HouseholdDetail, PersonRead } from "./householdApi";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateHeadEmail(email: string): string | null {
  const value = email.trim();
  if (value.length < 3) {
    return "required";
  }
  if (!EMAIL_PATTERN.test(value) || value.length > 320) {
    return "emailInvalid";
  }
  return null;
}

export function validateVerificationCode(code: string): string | null {
  if (!/^\d{6}$/.test(code)) {
    return "codeInvalid";
  }
  return null;
}

export default function HeadEmailSection({
  household,
  people,
  busy,
  error,
  onSaveEmail,
  onRequestCode,
  onVerify,
  onSetHead,
}: {
  household: HouseholdDetail;
  people: PersonRead[];
  busy: boolean;
  error: unknown;
  onSaveEmail: (personId: string, email: string) => void;
  onRequestCode: (personId: string) => void;
  onVerify: (personId: string, code: string) => void;
  onSetHead: (personId: string) => void;
}) {
  const { t } = useTranslation();
  const activePeople = people.filter((person) => person.status === "active");
  const [personId, setPersonId] = useState(household.head_person_id ?? activePeople[0]?.id ?? "");
  const selected = people.find((person) => person.id === personId) ?? null;
  const [email, setEmail] = useState(selected?.email ?? "");
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  function pickPerson(nextId: string) {
    setPersonId(nextId);
    const next = people.find((person) => person.id === nextId);
    setEmail(next?.email ?? "");
    setCode("");
    setFieldError(null);
  }

  function saveEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      return;
    }
    const problem = validateHeadEmail(email);
    setFieldError(problem);
    if (problem) {
      return;
    }
    onSaveEmail(selected.id, email.trim());
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) {
      return;
    }
    const problem = validateVerificationCode(code);
    setFieldError(problem);
    if (problem) {
      return;
    }
    onVerify(selected.id, code);
  }

  return (
    <section className="mt-8 space-y-4">
      <h2 className="text-2xl font-semibold">{t("householdHead")}</h2>
      <p className="text-base text-slate-700">{t("headEmailOnly")}</p>
      {activePeople.length === 0 ? (
        <p className="text-lg text-slate-600">{t("noActiveMembers")}</p>
      ) : (
        <>
          <label htmlFor="head-person" className="block text-lg font-medium">
            {t("chooseHeadMember")}
          </label>
          <select
            id="head-person"
            value={personId}
            onChange={(event) => pickPerson(event.target.value)}
            className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
          >
            {activePeople.map((person) => (
              <option key={person.id} value={person.id}>
                {person.full_name}
              </option>
            ))}
          </select>
          {selected ? (
            <>
              {selected.email_verified_at ? (
                <p className="text-lg text-teal-900">{t("emailVerified")}</p>
              ) : selected.email ? (
                <p className="text-lg text-slate-700">{t("emailNotVerified")}</p>
              ) : null}
              <form className="space-y-3" onSubmit={saveEmail} noValidate>
                <label htmlFor="head-email" className="block text-lg font-medium">
                  {t("headEmail")}
                </label>
                <input
                  id="head-email"
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
                />
                {fieldError === "required" || fieldError === "emailInvalid" ? (
                  <p role="alert" className="text-base text-red-800">
                    {t(`fieldError.${fieldError}`)}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                >
                  {t("saveHeadEmail")}
                </button>
              </form>
              {selected.email && !selected.email_verified_at ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-60"
                    onClick={() => onRequestCode(selected.id)}
                  >
                    {t("sendCode")}
                  </button>
                  <form className="space-y-3" onSubmit={verify} noValidate>
                    <label htmlFor="email-code" className="block text-lg font-medium">
                      {t("verificationCode")}
                    </label>
                    <input
                      id="email-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      className="min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
                    />
                    {fieldError === "codeInvalid" ? (
                      <p role="alert" className="text-base text-red-800">
                        {t("fieldError.codeInvalid")}
                      </p>
                    ) : null}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                    >
                      {t("verifyCode")}
                    </button>
                  </form>
                </>
              ) : null}
              {household.head_person_id === selected.id ? (
                <p className="text-lg font-medium text-[#0a0a0a]">{t("isHouseholdHead")}</p>
              ) : (
                <button
                  type="button"
                  disabled={busy || !selected.email_verified_at}
                  className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                  onClick={() => onSetHead(selected.id)}
                >
                  {t("setAsHead")}
                </button>
              )}
            </>
          ) : null}
        </>
      )}
      {error ? <ErrorBanner error={error} /> : null}
    </section>
  );
}
