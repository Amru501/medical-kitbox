import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { Capacitor } from "@capacitor/core";
import { DB_KEY_STORAGE_PREFIX } from "../db/key";

export const APP_LOCK_STORAGE_KEY = "app_lock_state";
export const PIN_PATTERN = /^\d{6}$/;
export const MAX_PIN_ATTEMPTS = 10;
export const DEFAULT_PIN_ITERATIONS = 600_000;
const MIN_ALLOWED_ITERATIONS = 10_000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

// Growing delay (ms) after each wrong PIN; 10th wrong attempt triggers wipe.
const FAILURE_DELAYS_MS: Record<number, number> = {
  1: 0,
  2: 0,
  3: 5_000,
  4: 15_000,
  5: 30_000,
  6: 60_000,
  7: 120_000,
  8: 300_000,
  9: 600_000,
};

export interface LockStateStore {
  setKeyPrefix(prefix: string): Promise<void>;
  get(key: string): Promise<unknown>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<unknown>;
}

export type StoredLockState = {
  version: 1;
  salt: string;
  hash: string;
  iterations: number;
  failedAttempts: number;
  lockedUntil: number | null;
};

export type VerifyPinResult =
  | { status: "unlocked" }
  | { status: "invalid_format" }
  | { status: "not_set" }
  | { status: "cooldown"; retryAt: number; remainingAttempts: number }
  | { status: "wrong"; failedAttempts: number; remainingAttempts: number; retryAt: number | null }
  | { status: "wiped" };

function defaultStore(): LockStateStore {
  if (!Capacitor.isNativePlatform()) {
    // Refuse web/localStorage fallback for lock state and PIN hash.
    throw new Error("lock_native_required");
  }
  return SecureStorage;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function getPinFailureDelayMs(failedAttempts: number): number {
  if (failedAttempts <= 0) return 0;
  return FAILURE_DELAYS_MS[failedAttempts] ?? 600_000;
}

async function derivePinHash(pin: string, saltHex: string, iterations: number): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const saltBytes = hexToBytes(saltHex);
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    HASH_BYTES * 8,
  );
  return new Uint8Array(derived);
}

function isValidStoredState(value: unknown): value is StoredLockState {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    s.version === 1 &&
    typeof s.salt === "string" &&
    /^[0-9a-f]{32}$/.test(s.salt) &&
    typeof s.hash === "string" &&
    /^[0-9a-f]{64}$/.test(s.hash) &&
    typeof s.iterations === "number" &&
    Number.isInteger(s.iterations) &&
    s.iterations >= MIN_ALLOWED_ITERATIONS &&
    typeof s.failedAttempts === "number" &&
    Number.isInteger(s.failedAttempts) &&
    s.failedAttempts >= 0 &&
    (s.lockedUntil === null || (typeof s.lockedUntil === "number" && Number.isFinite(s.lockedUntil)))
  );
}

export async function loadLockState(store?: LockStateStore): Promise<StoredLockState | null> {
  const target = store ?? defaultStore();
  await target.setKeyPrefix(DB_KEY_STORAGE_PREFIX);
  const raw = await target.get(APP_LOCK_STORAGE_KEY);
  if (raw === null || raw === undefined) return null;
  const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!isValidStoredState(parsed)) {
    throw new Error("lock_state_invalid");
  }
  return parsed;
}

async function saveLockState(state: StoredLockState, store?: LockStateStore): Promise<void> {
  const target = store ?? defaultStore();
  await target.setKeyPrefix(DB_KEY_STORAGE_PREFIX);
  await target.set(APP_LOCK_STORAGE_KEY, JSON.stringify(state));
}

export async function clearLockState(store?: LockStateStore): Promise<void> {
  const target = store ?? defaultStore();
  await target.setKeyPrefix(DB_KEY_STORAGE_PREFIX);
  await target.remove(APP_LOCK_STORAGE_KEY);
}

export async function hasPin(store?: LockStateStore): Promise<boolean> {
  return (await loadLockState(store)) !== null;
}

export async function setPin(
  pin: string,
  options: { store?: LockStateStore; iterations?: number } = {},
): Promise<void> {
  if (!PIN_PATTERN.test(pin)) {
    throw new Error("pin_format_invalid");
  }
  const iterations = options.iterations ?? DEFAULT_PIN_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < MIN_ALLOWED_ITERATIONS) {
    throw new Error("pin_iterations_invalid");
  }
  const saltBytes = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hashBytes = await derivePinHash(pin, salt, iterations);
  const state: StoredLockState = {
    version: 1,
    salt,
    hash: bytesToHex(hashBytes),
    iterations,
    failedAttempts: 0,
    lockedUntil: null,
  };
  await saveLockState(state, options.store);
}

export async function verifyPin(
  pin: string,
  options: { store?: LockStateStore; now?: () => number } = {},
): Promise<VerifyPinResult> {
  if (!PIN_PATTERN.test(pin)) {
    return { status: "invalid_format" };
  }
  const now = (options.now ?? Date.now)();
  const state = await loadLockState(options.store);
  if (!state) {
    return { status: "not_set" };
  }
  if (state.lockedUntil !== null && now < state.lockedUntil) {
    return {
      status: "cooldown",
      retryAt: state.lockedUntil,
      remainingAttempts: Math.max(0, MAX_PIN_ATTEMPTS - state.failedAttempts),
    };
  }

  const candidate = await derivePinHash(pin, state.salt, state.iterations);
  const expected = hexToBytes(state.hash);
  if (constantTimeEqual(candidate, expected)) {
    if (state.failedAttempts !== 0 || state.lockedUntil !== null) {
      await saveLockState({ ...state, failedAttempts: 0, lockedUntil: null }, options.store);
    }
    return { status: "unlocked" };
  }

  const failedAttempts = state.failedAttempts + 1;
  if (failedAttempts >= MAX_PIN_ATTEMPTS) {
    return { status: "wiped" };
  }
  const delay = getPinFailureDelayMs(failedAttempts);
  const retryAt = delay > 0 ? now + delay : null;
  await saveLockState({ ...state, failedAttempts, lockedUntil: retryAt }, options.store);
  return {
    status: "wrong",
    failedAttempts,
    remainingAttempts: MAX_PIN_ATTEMPTS - failedAttempts,
    retryAt,
  };
}

export async function resetPinFailuresAfterBiometric(
  options: { store?: LockStateStore; now?: () => number } = {},
): Promise<{ ok: true } | { ok: false; retryAt: number }> {
  const now = (options.now ?? Date.now)();
  const state = await loadLockState(options.store);
  if (!state) return { ok: true };
  if (state.lockedUntil !== null && now < state.lockedUntil) {
    return { ok: false, retryAt: state.lockedUntil };
  }
  if (state.failedAttempts !== 0 || state.lockedUntil !== null) {
    await saveLockState({ ...state, failedAttempts: 0, lockedUntil: null }, options.store);
  }
  return { ok: true };
}
