import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LoginError } from "./LoginError";
import { login as loginSession, logout as logoutSession, restoreSession, type CurrentUser } from "./session";

export type AuthStatus = "loading" | "signedIn" | "signedOut";

type AuthState =
  | { status: "loading"; me: null }
  | { status: "signedOut"; me: null }
  | { status: "signedIn"; me: CurrentUser };

export type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", me: null });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await restoreSession();
        if (cancelled) {
          return;
        }
        if (me) {
          setState({ status: "signedIn", me });
        } else {
          setState({ status: "signedOut", me: null });
        }
      } catch {
        if (!cancelled) {
          setState({ status: "signedOut", me: null });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const me = await loginSession(email, password);
    setState({ status: "signedIn", me });
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutSession();
    } catch (error) {
      if (error instanceof LoginError) {
        throw error;
      }
    } finally {
      setState({ status: "signedOut", me: null });
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, login, logout }),
    [state, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
