/** Start after the local repository is available. The caller owns its lifecycle. */
export function scheduleSync(syncNow: () => Promise<void>, onFailure: () => void) {
  const trigger = () => {
    if (navigator.onLine) void syncNow().catch(onFailure);
  };
  window.addEventListener("online", trigger);
  const timer = window.setInterval(trigger, 180_000);
  trigger();
  return () => {
    window.removeEventListener("online", trigger);
    window.clearInterval(timer);
  };
}
