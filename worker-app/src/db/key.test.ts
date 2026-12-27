import { describe, expect, it, vi } from "vitest";
import {
  DB_KEY_STORAGE_NAME,
  DB_KEY_STORAGE_PREFIX,
  getOrCreateDatabaseKey,
  type SecureKeyStore,
} from "./key";

function makeStore(initial?: Record<string, unknown>): SecureKeyStore & {
  data: Map<string, unknown>;
  prefix: string | null;
} {
  const data = new Map<string, unknown>(Object.entries(initial ?? {}));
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
  };
}

describe("database encryption key", () => {
  it("generates a 256-bit hex key on first run and reuses it on later runs", async () => {
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const consoleInfo = vi.spyOn(console, "info").mockImplementation(() => {});
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(), setItem, removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 });
    const store = makeStore();

    try {
      const first = await getOrCreateDatabaseKey(store);
      const second = await getOrCreateDatabaseKey(store);

      expect(store.prefix).toBe(DB_KEY_STORAGE_PREFIX);
      expect(DB_KEY_STORAGE_PREFIX).toBe("kitbox-worker_");
      expect(first).toMatch(/^[0-9a-f]{64}$/);
      expect(second).toBe(first);
      expect(store.data.get(DB_KEY_STORAGE_NAME)).toBe(first);
      expect(store.set).toHaveBeenCalledTimes(1);
      expect(setItem).not.toHaveBeenCalled();
      expect(consoleLog).not.toHaveBeenCalled();
      expect(consoleInfo).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      consoleLog.mockRestore();
      consoleInfo.mockRestore();
    }
  });

  it("rejects a corrupted stored key instead of overwriting it", async () => {
    const store = makeStore({ [DB_KEY_STORAGE_NAME]: "not-a-valid-key" });
    await expect(getOrCreateDatabaseKey(store)).rejects.toThrow("db_key_invalid");
    expect(store.set).not.toHaveBeenCalled();
  });

  it("refuses to use the non-native web/localStorage fallback", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: vi.fn(), setItem, removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 });
    try {
      await expect(getOrCreateDatabaseKey()).rejects.toThrow("db_native_required");
      expect(setItem).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
