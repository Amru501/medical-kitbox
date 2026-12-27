import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { Capacitor } from "@capacitor/core";

// Matches src/auth/session.ts so both modules share the same Keystore namespace
// without overwriting each other's keys.
const STORAGE_PREFIX = "kitbox-worker_";
const DB_KEY_NAME = "db_encryption_key";
const DB_KEY_BYTES = 32;
const HEX_KEY_PATTERN = /^[0-9a-f]{64}$/;

export interface SecureKeyStore {
  setKeyPrefix(prefix: string): Promise<void>;
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<void>;
}

function defaultKeyStore(): SecureKeyStore {
  if (!Capacitor.isNativePlatform()) {
    // @aparajita/capacitor-secure-storage falls back to localStorage on web.
    // Refuse that fallback so the SQLCipher key is never written to localStorage.
    throw new Error("db_native_required");
  }
  return SecureStorage;
}

function generateHexKey(): string {
  const bytes = new Uint8Array(DB_KEY_BYTES);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Retrieve the SQLCipher encryption key from the Android Keystore via
 * @aparajita/capacitor-secure-storage, generating a 256-bit random key on first run.
 */
export async function getOrCreateDatabaseKey(store?: SecureKeyStore): Promise<string> {
  const target = store ?? defaultKeyStore();
  await target.setKeyPrefix(STORAGE_PREFIX);
  const existing = await target.get(DB_KEY_NAME);
  if (existing !== null && existing !== undefined) {
    if (typeof existing !== "string" || !HEX_KEY_PATTERN.test(existing)) {
      throw new Error("db_key_invalid");
    }
    return existing;
  }
  const created = generateHexKey();
  await target.set(DB_KEY_NAME, created);
  return created;
}

export const DB_KEY_STORAGE_PREFIX = STORAGE_PREFIX;
export const DB_KEY_STORAGE_NAME = DB_KEY_NAME;
