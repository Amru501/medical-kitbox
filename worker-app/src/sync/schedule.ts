export const SYNC_INTERVAL_MS = 300_000; // 5 minutes

/** Start after the local repository is available. The caller owns its lifecycle. */
export function scheduleSync(
  syncNow: () => Promise<void>,
  onFailure: () => void,
  intervalMs: number = SYNC_INTERVAL_MS,
) {
  const trigger = () => {
    if (navigator.onLine) void syncNow().catch(onFailure);
  };
  window.addEventListener("online", trigger);
  const timer = window.setInterval(trigger, intervalMs);
  trigger();
  return () => {
    window.removeEventListener("online", trigger);
    window.clearInterval(timer);
  };
}
