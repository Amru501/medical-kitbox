import { createContext, useContext } from "react";

export type AppLockContextValue = {
  requestLogout: () => Promise<void>;
};

export const AppLockContext = createContext<AppLockContextValue | null>(null);

export function useAppLock(): AppLockContextValue | null {
  return useContext(AppLockContext);
}
