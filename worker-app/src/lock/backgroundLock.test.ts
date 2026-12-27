import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_LOCK_MS, createBackgroundLockTracker } from "./backgroundLock";

describe("background lock tracker", () => {
  it("locks only after 2 minutes in background", () => {
    let now = 10_000;
    const onLock = vi.fn();
    const tracker = createBackgroundLockTracker(onLock, BACKGROUND_LOCK_MS, () => now);

    tracker.onBackground();
    now += BACKGROUND_LOCK_MS - 1;
    expect(tracker.onForeground()).toBe(false);
    expect(onLock).not.toHaveBeenCalled();

    tracker.onBackground();
    // Repeated background event must not extend the original timestamp.
    now += 30_000;
    tracker.onBackground();
    now += BACKGROUND_LOCK_MS - 30_000;
    expect(tracker.onForeground()).toBe(true);
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("ignores foreground without prior background or after reset", () => {
    const onLock = vi.fn();
    const tracker = createBackgroundLockTracker(onLock, 1_000, () => 0);
    expect(tracker.onForeground()).toBe(false);
    tracker.onBackground();
    tracker.reset();
    expect(tracker.onForeground()).toBe(false);
    expect(onLock).not.toHaveBeenCalled();
  });
});
