import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";

export type StatusDraft = { status: "deceased" | "moved"; status_date: string };

export function validateStatusForm(draft: Partial<StatusDraft>): { status?: string; status_date?: string } {
  const errors: { status?: string; status_date?: string } = {};
  if (draft.status !== "deceased" && draft.status !== "moved") {
    errors.status = "required";
  }
  if (!draft.status_date) {
    errors.status_date = "required";
  }
  return errors;
}

export default function PersonStatusForm({
  saving,
  onConfirm,
}: {
  saving: boolean;
  onConfirm: (draft: StatusDraft) => void;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<"deceased" | "moved" | "">("");
  const [statusDate, setStatusDate] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [errors, setErrors] = useState<{ status?: string; status_date?: string }>({});

  function goToConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validateStatusForm({
      status: status === "" ? undefined : status,
      status_date: statusDate,
    });
    setErrors(next);
    if (Object.keys(next).length > 0) {
      return;
    }
    setConfirming(true);
  }

  if (confirming && (status === "deceased" || status === "moved")) {
    return (
      <div className="mt-6 space-y-4">
        <p role="alert" className="text-lg text-slate-800">
          {t("statusConfirm", { status: t(`personStatus.${status}`), date: statusDate })}
        </p>
        <p className="text-base text-slate-600">{t("statusNeverDelete")}</p>
        <button
          type="button"
          disabled={saving}
          className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
          onClick={() => onConfirm({ status, status_date: statusDate })}
        >
          {saving ? t("saving") : t("confirmStatus")}
        </button>
        <button
          type="button"
          className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111]"
          onClick={() => setConfirming(false)}
        >
          {t("back")}
        </button>
      </div>
    );
  }

  return (
    <form className="mt-6 space-y-5" onSubmit={goToConfirm} noValidate>
      <fieldset className="space-y-3">
        <legend className="text-lg font-medium">{t("markStatus")}</legend>
        <label className="flex min-h-16 items-center gap-3 text-lg">
          <input
            type="radio"
            name="status"
            className="size-6"
            checked={status === "deceased"}
            onChange={() => setStatus("deceased")}
          />
          {t("personStatus.deceased")}
        </label>
        <label className="flex min-h-16 items-center gap-3 text-lg">
          <input
            type="radio"
            name="status"
            className="size-6"
            checked={status === "moved"}
            onChange={() => setStatus("moved")}
          />
          {t("personStatus.moved")}
        </label>
        {errors.status ? (
          <p role="alert" className="text-base text-red-800">
            {t(`fieldError.${errors.status}`)}
          </p>
        ) : null}
      </fieldset>
      <div>
        <label htmlFor="status-date" className="block text-lg font-medium">
          {t("statusDate")}
        </label>
        <input
          id="status-date"
          type="date"
          value={statusDate}
          onChange={(event) => setStatusDate(event.target.value)}
          className="mt-1.5 min-h-12 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg"
        />
        {errors.status_date ? (
          <p role="alert" className="mt-1 text-base text-red-800">
            {t(`fieldError.${errors.status_date}`)}
          </p>
        ) : null}
      </div>
      <button type="submit" className="min-h-14 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626]">
        {t("continue")}
      </button>
    </form>
  );
}
