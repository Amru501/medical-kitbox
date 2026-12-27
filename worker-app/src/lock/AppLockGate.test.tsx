import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../i18n";
import type { LocalRepository } from "../db/repository";
import type { QueueEntry, SyncItem } from "../sync/queue";
import { useAppLock } from "./AppLockContext";
import { AppLockGate, type AppLockDeps } from "./AppLockGate";
import { setPin, type LockStateStore } from "./pin";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    status: "signedIn" as "loading" | "signedIn" | "signedOut",
    me: null,
    login: vi.fn(),
    logout: vi.fn(async () => {}),
  },
}));

vi.mock("../auth/useAuth", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("./biometrics", () => ({
  nativeBiometrics: {
    isAvailable: async () => false,
    authenticate: async () => false,
  },
}));

function makeStore(): LockStateStore {
  const data = new Map<string, string>();
  return {
    setKeyPrefix: vi.fn(async () => {}),
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => { data.set(key, value); }),
    remove: vi.fn(async (key: string) => data.delete(key)),
  };
}

function makeFakeRepo(entries: QueueEntry[] = []): LocalRepository {
  return {
    list: vi.fn(async () => entries),
  } as unknown as LocalRepository;
}

const sampleItem: SyncItem = {
  client_id: "00000000-0000-4000-8000-000000000001",
  client_timestamp: "2026-01-01T00:00:00Z",
  operation: "create",
  kind: "household",
  data: { house_name: "Example", building_number: "1", village_or_ward: "Ward 0" },
};

function ProtectedApp() {
  const lock = useAppLock();
  return (
    <div>
      <h1>Protected content</h1>
      <button type="button" onClick={() => { void lock?.requestLogout(); }}>
        Trigger logout
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeEach(() => {
  mockAuth.status = "signedIn";
});

describe("AppLockGate", () => {
  it("requires 6-digit PIN setup on first run and then unlocks", async () => {
    const store = makeStore();
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => false, authenticate: async () => false },
      openRepository: vi.fn(async () => makeFakeRepo()),
      wipe: vi.fn(async (logout) => { await logout(); }),
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    expect(await screen.findByRole("heading", { name: "Set a 6-digit PIN" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Protected content" })).toBeNull();

    fireEvent.change(screen.getByLabelText("6-digit PIN"), { target: { value: "246810" } });
    fireEvent.change(screen.getByLabelText("Confirm 6-digit PIN"), { target: { value: "111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Save PIN" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Confirm 6-digit PIN"), { target: { value: "246810" } });
    fireEvent.click(screen.getByRole("button", { name: "Save PIN" }));
    expect(await screen.findByRole("heading", { name: "Protected content" })).toBeTruthy();
  });

  it("locks on cold start, supports biometrics, and re-locks after 2 min in background", async () => {
    let now = 0;
    const store = makeStore();
    await setPin("123456", { store, iterations: 10_000 });
    const authenticate = vi.fn(async () => true);
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => true, authenticate },
      openRepository: vi.fn(async () => makeFakeRepo()),
      wipe: vi.fn(async (logout) => { await logout(); }),
      now: () => now,
      backgroundTimeoutMs: 120_000,
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    expect(await screen.findByRole("heading", { name: "App locked" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Protected content" })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Use biometrics" }));
    expect(await screen.findByRole("heading", { name: "Protected content" })).toBeTruthy();
    expect(authenticate).toHaveBeenCalledTimes(1);

    // Go to background for 2 minutes and return.
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    now += 120_000;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(await screen.findByRole("heading", { name: "App locked" })).toBeTruthy();
  });

  it("wipes DB, key, and session after 10 wrong PIN attempts", async () => {
    let now = 0;
    const store = makeStore();
    await setPin("999999", { store, iterations: 10_000 });
    const wipe = vi.fn(async (logout: () => Promise<void>) => { await logout(); });
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => false, authenticate: async () => false },
      openRepository: vi.fn(async () => makeFakeRepo()),
      wipe,
      now: () => now,
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    expect(await screen.findByRole("heading", { name: "App locked" })).toBeTruthy();

    for (let i = 0; i < 10; i++) {
      now += 700_000; // advance past any cooldown
      fireEvent.change(screen.getByLabelText("6-digit PIN"), { target: { value: "000000" } });
      fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
      await waitFor(() => {
        if (i < 9) {
          expect(screen.getByRole("alert").textContent).toContain(`${9 - i} attempts left`);
        } else {
          expect(wipe).toHaveBeenCalledTimes(1);
        }
      });
    }
    expect(mockAuth.logout).toHaveBeenCalledTimes(1);
  });

  it("shows lost-data warning and requires confirmation if the DB cannot be opened", async () => {
    const store = makeStore();
    await setPin("123456", { store, iterations: 10_000 });
    const wipe = vi.fn(async (logout: () => Promise<void>) => { await logout(); });
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => false, authenticate: async () => false },
      openRepository: vi.fn(async () => { throw new Error("db_key_mismatch"); }),
      wipe,
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    expect(await screen.findByRole("heading", { name: "App locked" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("6-digit PIN"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByRole("heading", { name: "Database cannot be opened" })).toBeTruthy();
    expect(wipe).not.toHaveBeenCalled();

    const button = screen.getByRole("button", { name: "Erase local data and sign out" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(button.disabled).toBe(false);
    fireEvent.click(button);

    await waitFor(() => {
      expect(wipe).toHaveBeenCalledTimes(1);
    });
  });

  it("warns before wiping on logout when unsynced items exist", async () => {
    const store = makeStore();
    await setPin("123456", { store, iterations: 10_000 });
    const wipe = vi.fn(async (logout: () => Promise<void>) => { await logout(); });
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => false, authenticate: async () => false },
      openRepository: vi.fn(async () => makeFakeRepo([
        { item: sampleItem, state: "Queued", attempts: 0 },
      ])),
      wipe,
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    await screen.findByRole("heading", { name: "App locked" });
    fireEvent.change(screen.getByLabelText("6-digit PIN"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await screen.findByRole("heading", { name: "Protected content" });

    fireEvent.click(screen.getByRole("button", { name: "Trigger logout" }));
    expect(await screen.findByRole("heading", { name: "Unsynced data on device" })).toBeTruthy();
    expect(wipe).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("heading", { name: "Protected content" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Trigger logout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Log out and wipe data" }));
    await waitFor(() => {
      expect(wipe).toHaveBeenCalledTimes(1);
    });
  });

  it("wipes immediately on logout when everything is synced", async () => {
    const store = makeStore();
    await setPin("123456", { store, iterations: 10_000 });
    const wipe = vi.fn(async (logout: () => Promise<void>) => { await logout(); });
    const deps: AppLockDeps = {
      pinStore: store,
      biometrics: { isAvailable: async () => false, authenticate: async () => false },
      openRepository: vi.fn(async () => makeFakeRepo([
        { item: sampleItem, state: "Synced", attempts: 1, serverId: "s1" },
      ])),
      wipe,
    };

    render(<AppLockGate deps={deps}><ProtectedApp /></AppLockGate>);
    await screen.findByRole("heading", { name: "App locked" });
    fireEvent.change(screen.getByLabelText("6-digit PIN"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await screen.findByRole("heading", { name: "Protected content" });

    fireEvent.click(screen.getByRole("button", { name: "Trigger logout" }));
    await waitFor(() => {
      expect(wipe).toHaveBeenCalledTimes(1);
    });
  });
});
