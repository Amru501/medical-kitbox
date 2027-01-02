import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LocalRepository } from "../db/repository";
import { failureMessageKey, retryFailedEntries, summarizeQueue, type SyncCounts } from "../sync/status";

const EMPTY_COUNTS: SyncCounts = {
  queued: 0,
  syncing: 0,
  failed: 0,
  needsReview: 0,
  synced: 0,
  lastSyncedAt: null,
  lastFailure: null,
  retryableFailed: 0,
};

function formatLastSynced(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SyncStatusBar({
  repository,
  syncNow,
  onRetry,
}: {
  repository: LocalRepository;
  syncNow: () => Promise<void>;
  onRetry?: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [counts, setCounts] = useState<SyncCounts>(EMPTY_COUNTS);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const entries = await repository.list();
      setCounts(summarizeQueue(entries));
    } catch {
      // Keep previous counts if a transient read fails.
    }
  }, [repository]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      void refresh();
    }, 5_000);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refresh]);

  const handleSyncNow = async () => {
    setBusy(true);
    setSyncError(null);
    try {
      await syncNow();
    } catch {
      setSyncError(t("sync.failure.network"));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    setBusy(true);
    setSyncError(null);
    try {
      if (onRetry) {
        await onRetry();
      } else {
        await retryFailedEntries(repository);
        await syncNow();
      }
    } catch {
      setSyncError(t("sync.failure.network"));
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const isSyncing = busy || counts.syncing > 0;
  const failureText = syncError ?? (counts.failed > 0 || counts.needsReview > 0 ? t(failureMessageKey(counts.lastFailure)) : null);

  return (
    <section
      aria-label={t("sync.statusLabel")}
      className="border-b border-[#e6e4df] bg-white px-5 py-2.5 text-sm text-[#666562]"
    >
      <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {!online ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
              {t("sync.offline")}
            </span>
          ) : null}
          <span className="tabular-nums">
            {counts.lastSyncedAt
              ? t("sync.lastSynced", { time: formatLastSynced(counts.lastSyncedAt) })
              : t("sync.neverSynced")}
          </span>
          <span className="tabular-nums font-medium text-[#0a0a0a]">
            {t("sync.queuedCount", { count: counts.queued })}
          </span>
          <span
            className={`tabular-nums font-medium ${
              counts.failed > 0 ? "text-red-700" : "text-[#666562]"
            }`}
          >
            {t("sync.failedCount", { count: counts.failed })}
          </span>
          {counts.needsReview > 0 ? (
            <span className="tabular-nums font-medium text-orange-800">
              {t("sync.reviewCount", { count: counts.needsReview })}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          disabled={isSyncing}
          onClick={() => { void handleSyncNow(); }}
          className="min-h-9 rounded-full border border-[#d6d4ce] bg-white px-3.5 text-xs font-medium text-[#111111] transition hover:bg-[#f3f2ee] disabled:opacity-60"
        >
          {isSyncing ? t("sync.syncing") : t("sync.syncNow")}
        </button>
      </div>
      {failureText ? (
        <div
          role="alert"
          className="mx-auto mt-2 flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          <span>{failureText}</span>
          {counts.retryableFailed > 0 || syncError ? (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => { void handleRetry(); }}
              className="rounded-full bg-[#0a0a0a] px-3 py-1 text-xs font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
            >
              {t("retry")}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
