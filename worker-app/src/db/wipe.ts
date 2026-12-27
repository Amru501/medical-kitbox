import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { CapacitorSQLite } from "@capacitor-community/sqlite";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { APP_LOCK_STORAGE_KEY } from "../lock/pin";
import { DB_KEY_STORAGE_NAME, DB_KEY_STORAGE_PREFIX } from "./key";
import { DATABASE_NAME, resetEncryptedRepositoryConnection, type LocalRepository } from "./repository";

interface DatabaseWipePlugin {
  deleteDatabaseFile(options: { name: string }): Promise<{ deleted: boolean }>;
}

const DatabaseWipe = registerPlugin<DatabaseWipePlugin>("DatabaseWipe");

export interface WipeDeps {
  closeDatabase: () => Promise<void>;
  deleteDatabase: () => Promise<void>;
  clearPluginSecret: () => Promise<void>;
  removeSecureKeys: () => Promise<void>;
  logoutSession: () => Promise<void>;
}

async function defaultDeleteDatabase(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorSQLite.deleteDatabase({ database: DATABASE_NAME });
  } catch {
    // Fallback for unreadable/closed DBs where CapacitorSQLite refuses to delete
    // without an open connection or matching passphrase.
  }
  await DatabaseWipe.deleteDatabaseFile({ name: `${DATABASE_NAME}SQLite.db` });
}

async function defaultRemoveSecureKeys(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await SecureStorage.setKeyPrefix(DB_KEY_STORAGE_PREFIX);
  await SecureStorage.remove(DB_KEY_STORAGE_NAME);
  await SecureStorage.remove(APP_LOCK_STORAGE_KEY);
}

export async function countUnsyncedEntries(repo: Pick<LocalRepository, "list">): Promise<number> {
  const entries = await repo.list();
  return entries.filter((entry) => entry.state !== "Synced").length;
}

/**
 * Wipe the local encrypted SQLite database, its encryption key, the PIN lock
 * record, and the active auth session. Continues through all steps even if one fails.
 */
export async function wipeLocalData(
  logoutSession: () => Promise<void>,
  overrides: Partial<WipeDeps> = {},
): Promise<void> {
  const isNative = Capacitor.isNativePlatform();
  const deps: WipeDeps = {
    closeDatabase: overrides.closeDatabase ?? resetEncryptedRepositoryConnection,
    deleteDatabase: overrides.deleteDatabase ?? defaultDeleteDatabase,
    clearPluginSecret: overrides.clearPluginSecret ?? (async () => {
      if (!isNative) return;
      await CapacitorSQLite.clearEncryptionSecret();
    }),
    removeSecureKeys: overrides.removeSecureKeys ?? defaultRemoveSecureKeys,
    logoutSession: overrides.logoutSession ?? logoutSession,
  };

  // Delete before closing: @capacitor-community/sqlite's deleteDatabase() requires an
  // existing connection in dbDict and skips open() when the connection is already open.
  await deps.deleteDatabase().catch(() => undefined);
  await deps.closeDatabase().catch(() => undefined);
  await deps.clearPluginSecret().catch(() => undefined);
  await deps.removeSecureKeys().catch(() => undefined);
  await deps.logoutSession();
}
