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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-[#e6e4df] bg-[#faf9f6] px-5 py-4">
        <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="soft-aura rounded-3xl border border-[#e6e4df] p-5">
          <div className="rounded-2xl border border-[#e6e4df]/80 bg-white/95 p-6 shadow-xs backdrop-blur">
            <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a]">{t("lock.setupTitle")}</h1>
            <p className="mt-2 text-base text-[#666562]">{t("lock.setupDescription")}</p>
            <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
              <label className="block">
                <span className="block text-sm font-medium text-[#0a0a0a]">{t("lock.pinLabel")}</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="mt-1.5 min-h-14 w-full rounded-xl border border-[#d6d4ce] bg-white px-4 text-lg"
                />
              </label>
              <label className="block">
                <span className="block text-sm font-medium text-[#0a0a0a]">{t("lock.confirmPinLabel")}</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="mt-1.5 min-h-14 w-full rounded-xl border border-[#d6d4ce] bg-white px-4 text-lg"
                />
              </label>
              {shownError ? (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-base font-medium text-red-700">
                  {shownError}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={busy}
                className="min-h-16 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
              >
                {t("lock.savePin")}
              </button>
            </form>
          </div>
        </div>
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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-[#e6e4df] bg-[#faf9f6] px-5 py-4">
        <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="soft-aura rounded-3xl border border-[#e6e4df] p-5">
          <div className="rounded-2xl border border-[#e6e4df]/80 bg-white/95 p-6 shadow-xs backdrop-blur">
            <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a]">{t("lock.unlockTitle")}</h1>
            <p className="mt-2 text-base text-[#666562]">{t("lock.unlockDescription")}</p>
            <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
              <label className="block">
                <span className="block text-sm font-medium text-[#0a0a0a]">{t("lock.pinLabel")}</span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  className="mt-1.5 min-h-14 w-full rounded-xl border border-[#d6d4ce] bg-white px-4 text-lg"
                />
              </label>
              {error ? (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-base font-medium text-red-700">
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={busy}
                className="min-h-16 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
              >
                {t("lock.unlockButton")}
              </button>
              {biometricsAvailable ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { void onBiometric(); }}
                  className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-60"
                >
                  {t("lock.useBiometrics")}
                </button>
              ) : null}
            </form>
          </div>
        </div>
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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-red-200 bg-red-50 px-5 py-4">
        <p className="text-base font-semibold tracking-tight text-red-900">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="rounded-3xl border border-red-200 bg-white p-6">
          <h1 className="text-2xl font-semibold tracking-tight text-red-900">{t("lock.dbUnreadableTitle")}</h1>
          <p className="mt-3 text-base text-[#0a0a0a]">{t("lock.dbUnreadableBody")}</p>
          <label className="mt-6 flex items-start gap-3 text-base text-[#0a0a0a]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-1 h-5 w-5 accent-red-800"
            />
            <span>{t("lock.dbUnreadableConfirmLabel")}</span>
          </label>
          <button
            type="button"
            disabled={!confirmed || busy}
            onClick={() => { void onConfirmWipe(); }}
            className="mt-6 min-h-16 w-full rounded-full bg-red-800 text-lg font-medium text-white transition hover:bg-red-900 disabled:opacity-50"
          >
            {t("lock.dbUnreadableAction")}
          </button>
        </div>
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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-amber-200 bg-amber-50 px-5 py-4">
        <p className="text-base font-semibold tracking-tight text-amber-900">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="rounded-3xl border border-amber-200 bg-white p-6">
          <h1 className="text-2xl font-semibold tracking-tight text-amber-900">{t("lock.logoutWarningTitle")}</h1>
          <p className="mt-3 text-base text-[#0a0a0a]">
            {t("lock.logoutWarningBody", { count: unsyncedCount })}
          </p>
          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => { void onConfirm(); }}
              className="min-h-16 w-full rounded-full bg-red-800 text-lg font-medium text-white transition hover:bg-red-900 disabled:opacity-60"
            >
              {t("lock.logoutConfirm")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-14 w-full rounded-full border border-[#d6d4ce] bg-white text-lg font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-60"
            >
              {t("lock.cancel")}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
