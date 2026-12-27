import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { PIN_PATTERN } from "./pin";

export function PinSetupScreen({
  onSubmit,
  error: externalError,
  busy,
}: {
  onSubmit: (pin: string) => Promise<void>;
  error?: string | null;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const shownError = error ?? externalError ?? null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!PIN_PATTERN.test(pin)) {
      setError(t("lock.formatError"));
      return;
    }
    if (pin !== confirm) {
      setError(t("lock.mismatchError"));
      return;
    }
    setError(null);
    await onSubmit(pin);
    setPin("");
    setConfirm("");
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-8">
        <h1 className="text-2xl font-bold">{t("lock.setupTitle")}</h1>
        <p className="mt-2 text-base text-slate-700">{t("lock.setupDescription")}</p>
        <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
          <label className="block">
            <span className="block font-medium text-slate-900">{t("lock.pinLabel")}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="mt-1 min-h-14 w-full rounded-md border border-slate-400 bg-white px-4 text-lg"
            />
          </label>
          <label className="block">
            <span className="block font-medium text-slate-900">{t("lock.confirmPinLabel")}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="mt-1 min-h-14 w-full rounded-md border border-slate-400 bg-white px-4 text-lg"
            />
          </label>
          {shownError ? <p role="alert" className="text-base font-medium text-red-700">{shownError}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white disabled:opacity-60"
          >
            {t("lock.savePin")}
          </button>
        </form>
      </main>
    </div>
  );
}

export function PinUnlockScreen({
  onSubmitPin,
  onBiometric,
  biometricsAvailable,
  error,
  busy,
}: {
  onSubmitPin: (pin: string) => Promise<void>;
  onBiometric: () => Promise<void>;
  biometricsAvailable: boolean;
  error: string | null;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [pin, setPin] = useState("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const entered = pin;
    setPin("");
    await onSubmitPin(entered);
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-8">
        <h1 className="text-2xl font-bold">{t("lock.unlockTitle")}</h1>
        <p className="mt-2 text-base text-slate-700">{t("lock.unlockDescription")}</p>
        <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
          <label className="block">
            <span className="block font-medium text-slate-900">{t("lock.pinLabel")}</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="mt-1 min-h-14 w-full rounded-md border border-slate-400 bg-white px-4 text-lg"
            />
          </label>
          {error ? <p role="alert" className="text-base font-medium text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white disabled:opacity-60"
          >
            {t("lock.unlockButton")}
          </button>
          {biometricsAvailable ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => { void onBiometric(); }}
              className="min-h-14 w-full rounded-md border border-teal-800 bg-white text-lg font-semibold text-teal-800 disabled:opacity-60"
            >
              {t("lock.useBiometrics")}
            </button>
          ) : null}
        </form>
      </main>
    </div>
  );
}

export function DbUnreadableScreen({
  onConfirmWipe,
  busy,
}: {
  onConfirmWipe: () => Promise<void>;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const [confirmed, setConfirmed] = useState(false);

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-red-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-8">
        <h1 className="text-2xl font-bold text-red-900">{t("lock.dbUnreadableTitle")}</h1>
        <p className="mt-3 text-base text-slate-800">{t("lock.dbUnreadableBody")}</p>
        <label className="mt-6 flex items-start gap-3 text-base text-slate-900">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-1 h-5 w-5"
          />
          <span>{t("lock.dbUnreadableConfirmLabel")}</span>
        </label>
        <button
          type="button"
          disabled={!confirmed || busy}
          onClick={() => { void onConfirmWipe(); }}
          className="mt-6 min-h-16 w-full rounded-md bg-red-800 text-lg font-semibold text-white disabled:opacity-50"
        >
          {t("lock.dbUnreadableAction")}
        </button>
      </main>
    </div>
  );
}

export function LogoutWarningScreen({
  unsyncedCount,
  onConfirm,
  onCancel,
  busy,
}: {
  unsyncedCount: number;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-amber-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-8">
        <h1 className="text-2xl font-bold text-amber-900">{t("lock.logoutWarningTitle")}</h1>
        <p className="mt-3 text-base text-slate-800">
          {t("lock.logoutWarningBody", { count: unsyncedCount })}
        </p>
        <div className="mt-6 space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => { void onConfirm(); }}
            className="min-h-16 w-full rounded-md bg-red-800 text-lg font-semibold text-white disabled:opacity-60"
          >
            {t("lock.logoutConfirm")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-14 w-full rounded-md border border-slate-400 bg-white text-lg font-semibold text-slate-900 disabled:opacity-60"
          >
            {t("lock.cancel")}
          </button>
        </div>
      </main>
    </div>
  );
}
