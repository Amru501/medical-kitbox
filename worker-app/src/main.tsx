import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "./auth/AuthContext";
import RouteGuard from "./auth/RouteGuard";
import { AppLockGate } from "./lock/AppLockGate";
import "./i18n";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <AppLockGate>
        <RouteGuard />
      </AppLockGate>
    </AuthProvider>
  </StrictMode>,
);
