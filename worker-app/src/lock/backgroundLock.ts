export const BACKGROUND_LOCK_MS = 2 * 60 * 1000;

export function createBackgroundLockTracker(
  onLock: () => void,
  timeoutMs: number = BACKGROUND_LOCK_MS,
  now: () => number = Date.now,
) {
  let backgroundedAt: number | null = null;

  return {
    onBackground() {
      if (backgroundedAt === null) {
        backgroundedAt = now();
      }
    },
    onForeground() {
      if (backgroundedAt === null) return false;
      const elapsed = now() - backgroundedAt;
      backgroundedAt = null;
      if (elapsed >= timeoutMs) {
        onLock();
        return true;
      }
      return false;
    },
    reset() {
      backgroundedAt = null;
    },
  };
}
