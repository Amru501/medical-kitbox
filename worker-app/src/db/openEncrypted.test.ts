import { beforeEach, describe, expect, it, vi } from "vitest";
import { DB_KEY_STORAGE_NAME, type SecureKeyStore } from "./key";

const calls: string[] = [];
let connectionOpen = false;
let secretStored = false;

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
}));

vi.mock("@capacitor-community/sqlite", () => ({
  CapacitorSQLite: {},
  SQLiteConnection: class {
    async isSecretStored() {
      return { result: secretStored };
    }
    async checkEncryptionSecret() {
      calls.push("checkEncryptionSecret");
      connectionOpen = false;
      return { result: true };
    }
    async setEncryptionSecret() {
      calls.push("setEncryptionSecret");
      connectionOpen = false;
      secretStored = true;
    }
    async clearEncryptionSecret() {
      calls.push("clearEncryptionSecret");
      // Mirror CapacitorSQLite.java: clearEncryptionSecret() closes all connections.
      connectionOpen = false;
      secretStored = false;
    }
    async isConnection() {
      return { result: false };
    }
    async createConnection() {
      calls.push("createConnection");
      return {
        async open() {
          calls.push("open");
          connectionOpen = true;
        },
        async execute(sql: string, transaction?: boolean) {
          if (!connectionOpen) throw new Error("Database not opened");
          calls.push(`execute:${String(transaction)}:${sql.slice(0, 18)}`);
        },
        async run() {
          if (!connectionOpen) throw new Error("Database not opened");
        },
        async query() {
          if (!connectionOpen) throw new Error("Database not opened");
          return { values: [{ version: 2 }] };
        },
        async beginTransaction() {
          if (!connectionOpen) throw new Error("Database not opened");
        },
        async commitTransaction() {
          if (!connectionOpen) throw new Error("Database not opened");
        },
        async rollbackTransaction() {
          if (!connectionOpen) throw new Error("Database not opened");
        },
      };
    }
    async closeConnection() {
      calls.push("closeConnection");
      connectionOpen = false;
    }
  },
}));

import { openEncryptedRepository } from "./repository";

function makeKeyStore(): SecureKeyStore {
  const data = new Map<string, unknown>([
    [DB_KEY_STORAGE_NAME, "a".repeat(64)],
  ]);
  return {
    setKeyPrefix: vi.fn(async () => {}),
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      data.set(key, value);
    }),
  };
}

describe("openEncryptedRepository native lifecycle", () => {
  beforeEach(() => {
    calls.length = 0;
    connectionOpen = false;
    secretStored = false;
  });

  it("keeps the SQLCipher connection open and clears the plugin secret only on close", async () => {
    const repo = await openEncryptedRepository(makeKeyStore());
    expect(connectionOpen).toBe(true);
    expect(calls).not.toContain("clearEncryptionSecret");
    expect(calls).toContain("execute:false:PRAGMA foreign_key");

    await repo.close?.();
    expect(calls.slice(-2)).toEqual(["closeConnection", "clearEncryptionSecret"]);
    expect(connectionOpen).toBe(false);
    expect(secretStored).toBe(false);
  });
});
