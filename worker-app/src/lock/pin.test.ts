import { describe, expect, it, vi } from "vitest";
import {
  APP_LOCK_STORAGE_KEY,
  DEFAULT_PIN_ITERATIONS,
  getPinFailureDelayMs,
  loadLockState,
  MAX_PIN_ATTEMPTS,
  resetPinFailuresAfterBiometric,
  setPin,
  verifyPin,
  type LockStateStore,
} from "./pin";

function makeStore(): LockStateStore & { data: Map<string, string>; prefix: string | null } {
  const data = new Map<string, string>();
  let prefix: string | null = null;
  return {
    data,
    get prefix() {
      return prefix;
    },
    setKeyPrefix: vi.fn(async (next: string) => {
      prefix = next;
    }),
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      data.set(key, value);
    }),
    remove: vi.fn(async (key: string) => data.delete(key)),
  };
}

describe("PIN lock storage and backoff", () => {
  it("stores a salted slow PBKDF2 hash and never stores the raw PIN or uses localStorage", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(), setItem, removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 });
    const storeA = makeStore();
    const storeB = makeStore();
    try {
      await setPin("482913", { store: storeA }); // default 600,000 iterations
      await setPin("482913", { store: storeB, iterations: 10_000 });

      const rawA = storeA.data.get(APP_LOCK_STORAGE_KEY)!;
      const stateA = await loadLockState(storeA);
      const stateB = await loadLockState(storeB);

      expect(rawA).not.toContain("482913");
      expect(stateA?.iterations).toBe(DEFAULT_PIN_ITERATIONS);
      expect(DEFAULT_PIN_ITERATIONS).toBe(600_000);
      expect(stateA?.salt).not.toBe(stateB?.salt);
      expect(stateA?.hash).not.toBe(stateB?.hash);
      expect(storeA.prefix).toBe("kitbox-worker_");
      expect(setItem).not.toHaveBeenCalled();
      expect(consoleLog).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      consoleLog.mockRestore();
    }
  });

  it("refuses non-native web/localStorage fallback", async () => {
    await expect(setPin("123456")).rejects.toThrow("lock_native_required");
    await expect(verifyPin("123456")).rejects.toThrow("lock_native_required");
  });

  it("validates 6-digit format without consuming attempts", async () => {
    const store = makeStore();
    await setPin("123456", { store, iterations: 10_000 });
    await expect(setPin("12345", { store, iterations: 10_000 })).rejects.toThrow("pin_format_invalid");
    await expect(setPin("12ab56", { store, iterations: 10_000 })).rejects.toThrow("pin_format_invalid");
    expect(await verifyPin("123", { store })).toEqual({ status: "invalid_format" });
    expect((await loadLockState(store))?.failedAttempts).toBe(0);
  });

  it("applies growing delays, respects cooldown, and signals wipe on the 10th wrong PIN", async () => {
    let now = 1_000;
    const store = makeStore();
    await setPin("654321", { store, iterations: 10_000 });

    for (let attempt = 1; attempt < MAX_PIN_ATTEMPTS; attempt++) {
      const result = await verifyPin("000000", { store, now: () => now });
      const expectedDelay = getPinFailureDelayMs(attempt);
      expect(result).toEqual({
        status: "wrong",
        failedAttempts: attempt,
        remainingAttempts: MAX_PIN_ATTEMPTS - attempt,
        retryAt: expectedDelay > 0 ? now + expectedDelay : null,
      });

      if (expectedDelay > 0) {
        // Attempt during cooldown must not increment failedAttempts.
        const blocked = await verifyPin("654321", { store, now: () => now + 100 });
        expect(blocked).toEqual({
          status: "cooldown",
          retryAt: now + expectedDelay,
          remainingAttempts: MAX_PIN_ATTEMPTS - attempt,
        });
        expect((await loadLockState(store))?.failedAttempts).toBe(attempt);
        now += expectedDelay;
      }
    }

    // 10th wrong attempt triggers wipe.
    expect(await verifyPin("000000", { store, now: () => now })).toEqual({ status: "wiped" });
  });

  it("resets failures on correct PIN or biometric unlock when not in cooldown", async () => {
    let now = 0;
    const store = makeStore();
    await setPin("135790", { store, iterations: 10_000 });

    await verifyPin("000000", { store, now: () => now });
    await verifyPin("000000", { store, now: () => now });
    await verifyPin("000000", { store, now: () => now }); // 5s cooldown

    expect(await resetPinFailuresAfterBiometric({ store, now: () => now + 1_000 })).toEqual({
      ok: false,
      retryAt: 5_000,
    });
    now = 5_000;
    expect(await resetPinFailuresAfterBiometric({ store, now: () => now })).toEqual({ ok: true });
    expect((await loadLockState(store))?.failedAttempts).toBe(0);

    await verifyPin("000000", { store, now: () => now });
    expect(await verifyPin("135790", { store, now: () => now })).toEqual({ status: "unlocked" });
    expect((await loadLockState(store))?.failedAttempts).toBe(0);
  });
});
