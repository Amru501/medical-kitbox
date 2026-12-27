import { createContext, useContext } from "react";
import type { LocalRepository } from "../db/repository";

export type AppLockContextValue = {
  requestLogout: () => Promise<void>;
  repository: LocalRepository | null;
  syncNow: () => Promise<void>;
};

export const AppLockContext = createContext<AppLockContextValue | null>(null);

export function useAppLock(): AppLockContextValue | null {
  return useContext(AppLockContext);
}
