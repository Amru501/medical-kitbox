import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import App from "../App";
import LoginPage from "./LoginPage";
import { useAuth } from "./useAuth";

const LOGIN_HASH = "#/login";
const APP_HASH = "#/";

export default function RouteGuard() {
  const { t } = useTranslation();
  const { status } = useAuth();
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (status === "signedOut" && hash !== LOGIN_HASH) {
      window.location.hash = LOGIN_HASH;
    }
    if (status === "signedIn" && hash === LOGIN_HASH) {
      window.location.hash = APP_HASH;
    }
  }, [status, hash]);

  if (status === "loading") {
    return (
      <div className="min-h-dvh bg-slate-50 text-slate-900">
        <p role="status" className="px-5 py-8 text-lg">
          {t("sessionLoading")}
        </p>
      </div>
    );
  }

  if (status === "signedOut") {
    return <LoginPage />;
  }

  return <App />;
}
