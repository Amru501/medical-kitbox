import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/useAuth";
import { getEncryptedRepository, type LocalRepository } from "../db/repository";
import { countUnsyncedEntries, wipeLocalData } from "../db/wipe";
import { startPersistentSync } from "../sync/persistentQueue";
import { AppLockContext } from "./AppLockContext";
import { BACKGROUND_LOCK_MS, createBackgroundLockTracker } from "./backgroundLock";
import { nativeBiometrics, type BiometricAdapter } from "./biometrics";
import {
  DbUnreadableScreen,
  LogoutWarningScreen,
  PinSetupScreen,
  PinUnlockScreen,
} from "./LockScreens";
import {
  hasPin,
  resetPinFailuresAfterBiometric,
  setPin,
  verifyPin,
  type LockStateStore,
} from "./pin";

export type LockPhase =
  | "checking"
  | "setup"
  | "locked"
  | "unlocked"
  | "dbUnreadable"
  | "confirmLogout"
  | "unsupported";

export type AppLockDeps = {
  pinStore?: LockStateStore;
  biometrics?: BiometricAdapter;
  openRepository?: () => Promise<LocalRepository>;
  wipe?: (logoutSession: () => Promise<void>) => Promise<void>;
  now?: () => number;
  backgroundTimeoutMs?: number;
};

export function AppLockGate({
  children,
  deps,
}: {
  children: ReactNode;
  deps?: AppLockDeps;
}) {
  const { t } = useTranslation();
  const { status, logout } = useAuth();
  const [phase, setPhase] = useState<LockPhase>("checking");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [repository, setRepository] = useState<LocalRepository | null>(null);
  const repoRef = useRef<LocalRepository | null>(null);
  const syncNowRef = useRef<() => Promise<void>>(async () => {});
  const stopSyncRef = useRef<(() => void) | null>(null);

  const pinStore = deps?.pinStore;
  const biometrics = deps?.biometrics ?? nativeBiometrics;
  const openRepository = deps?.openRepository ?? getEncryptedRepository;
  const wipe = deps?.wipe ?? wipeLocalData;
  const now = deps?.now ?? Date.now;
  const backgroundTimeoutMs = deps?.backgroundTimeoutMs ?? BACKGROUND_LOCK_MS;

  const lockNow = useCallback(() => {
    setError(null);
    setPhase((prev) => (prev === "unlocked" || prev === "confirmLogout" ? "locked" : prev));
  }, []);

  // Track 2-minute background timeout across native appStateChange and DOM visibilitychange.
  useEffect(() => {
    if (status !== "signedIn") return;
    const tracker = createBackgroundLockTracker(lockNow, backgroundTimeoutMs, now);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") tracker.onBackground();
      else tracker.onForeground();
    };
    document.addEventListener("visibilitychange", onVisibility);

    let removeAppListener: (() => void) | undefined;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
        if (!isActive) tracker.onBackground();
        else tracker.onForeground();
      }).then((handle) => {
        removeAppListener = () => {
          void handle.remove();
        };
      });
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      removeAppListener?.();
      tracker.reset();
    };
  }, [status, lockNow, backgroundTimeoutMs, now]);

  // On cold start (or right after sign-in), require PIN setup or unlock.
  useEffect(() => {
    if (status !== "signedIn") {
      repoRef.current = null;
      setPhase("checking");
      setError(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const configured = await hasPin(pinStore);
        if (cancelled) return;
        setPhase(configured ? "locked" : "setup");
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.message === "lock_native_required") {
          setPhase("unsupported");
        } else {
          setPhase("dbUnreadable");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, pinStore]);

  useEffect(() => {
    if (phase !== "locked") return;
    let cancelled = false;
    void biometrics.isAvailable().then((available) => {
      if (!cancelled) setBiometricsAvailable(available);
    });
    return () => {
      cancelled = true;
    };
  }, [phase, biometrics]);

  const openDbAndUnlock = useCallback(async () => {
    try {
      const repo = await openRepository();
      repoRef.current = repo;
      setRepository(repo);
      stopSyncRef.current?.();
      try {
        const started = await startPersistentSync(repo, () => undefined);
        syncNowRef.current = started.syncNow;
        stopSyncRef.current = started.stop;
      } catch {
        // Keep the unlocked local DB usable even if initial sync scheduling fails.
      }
      setError(null);
      setPhase("unlocked");
    } catch (err) {
      // Do not silently delete or recreate an unreadable encrypted database.
      stopSyncRef.current?.();
      stopSyncRef.current = null;
      repoRef.current = null;
      setRepository(null);
      if (err instanceof Error && err.message === "db_native_required") {
        setPhase("unsupported");
      } else {
        setPhase("dbUnreadable");
      }
    }
  }, [openRepository]);

  const handleSetupPin = useCallback(async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      await setPin(pin, { store: pinStore });
      await openDbAndUnlock();
    } catch {
      setError(t("lock.genericError"));
    } finally {
      setBusy(false);
    }
  }, [pinStore, openDbAndUnlock, t]);

  const handleUnlockPin = useCallback(async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await verifyPin(pin, { store: pinStore, now });
      if (result.status === "unlocked") {
        await openDbAndUnlock();
      } else if (result.status === "invalid_format") {
        setError(t("lock.formatError"));
      } else if (result.status === "not_set") {
        setPhase("setup");
      } else if (result.status === "cooldown") {
        const seconds = Math.max(1, Math.ceil((result.retryAt - now()) / 1000));
        setError(t("lock.cooldown", { seconds }));
      } else if (result.status === "wrong") {
        if (result.retryAt !== null) {
          const seconds = Math.max(1, Math.ceil((result.retryAt - now()) / 1000));
          setError(`${t("lock.wrongPin", { count: result.remainingAttempts })} ${t("lock.cooldown", { seconds })}`);
        } else {
          setError(t("lock.wrongPin", { count: result.remainingAttempts }));
        }
      } else if (result.status === "wiped") {
        repoRef.current = null;
        await wipe(logout);
      }
    } catch {
      setError(t("lock.genericError"));
    } finally {
      setBusy(false);
    }
  }, [pinStore, now, openDbAndUnlock, wipe, logout, t]);

  const handleBiometricUnlock = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const ok = await biometrics.authenticate(t("lock.biometricReason"));
      if (!ok) {
        setError(t("lock.biometricFailed"));
        return;
      }
      const allowed = await resetPinFailuresAfterBiometric({ store: pinStore, now });
      if (!allowed.ok) {
        const seconds = Math.max(1, Math.ceil((allowed.retryAt - now()) / 1000));
        setError(t("lock.cooldown", { seconds }));
        return;
      }
      await openDbAndUnlock();
    } catch {
      setError(t("lock.biometricFailed"));
    } finally {
      setBusy(false);
    }
  }, [biometrics, pinStore, now, openDbAndUnlock, t]);

  const handleConfirmedWipeAndLogout = useCallback(async () => {
    setBusy(true);
    try {
      stopSyncRef.current?.();
      stopSyncRef.current = null;
      repoRef.current = null;
      setRepository(null);
      await wipe(logout);
    } finally {
      setBusy(false);
    }
  }, [wipe, logout]);

  const requestLogout = useCallback(async () => {
    if (repoRef.current) {
      const count = await countUnsyncedEntries(repoRef.current);
      if (count > 0) {
        setUnsyncedCount(count);
        setPhase("confirmLogout");
        return;
      }
    }
    await handleConfirmedWipeAndLogout();
  }, [handleConfirmedWipeAndLogout]);

  const syncNow = useCallback(() => syncNowRef.current(), []);

  useEffect(() => () => {
    stopSyncRef.current?.();
    stopSyncRef.current = null;
  }, []);

  const contextValue = useMemo(
    () => ({ requestLogout, repository, syncNow }),
    [requestLogout, repository, syncNow],
  );

  if (status !== "signedIn") {
    return <>{children}</>;
  }

  if (phase === "checking") {
    return (
      <div className="min-h-dvh bg-slate-50 text-slate-900">
        <p role="status" className="px-5 py-8 text-lg">{t("lock.checking")}</p>
      </div>
    );
  }

  if (phase === "unsupported") {
    return (
      <div className="min-h-dvh bg-slate-50 text-slate-900">
        <header className="bg-teal-800 px-5 py-5 text-white">
          <p className="text-lg font-semibold">{t("appName")}</p>
        </header>
        <main className="mx-auto max-w-md px-5 py-8">
          <p role="alert" className="text-base text-slate-800">{t("lock.nativeRequired")}</p>
          <button
            type="button"
            onClick={() => { void logout(); }}
            className="mt-6 min-h-14 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
          >
            {t("logout")}
          </button>
        </main>
      </div>
    );
  }

  if (phase === "setup") {
    return <PinSetupScreen onSubmit={handleSetupPin} error={error} busy={busy} />;
  }

  if (phase === "locked") {
    return (
      <PinUnlockScreen
        onSubmitPin={handleUnlockPin}
        onBiometric={handleBiometricUnlock}
        biometricsAvailable={biometricsAvailable}
        error={error}
        busy={busy}
      />
    );
  }

  if (phase === "dbUnreadable") {
    return (
      <DbUnreadableScreen
        onConfirmWipe={handleConfirmedWipeAndLogout}
        busy={busy}
      />
    );
  }

  if (phase === "confirmLogout") {
    return (
      <LogoutWarningScreen
        unsyncedCount={unsyncedCount}
        onConfirm={handleConfirmedWipeAndLogout}
        onCancel={() => setPhase("unlocked")}
        busy={busy}
      />
    );
  }

  return (
    <AppLockContext.Provider value={contextValue}>
      {children}
    </AppLockContext.Provider>
  );
}
