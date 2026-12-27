import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./auth/useAuth";
import { useAppLock } from "./lock/AppLockContext";
import ConsentPage from "./households/ConsentPage";
import CreateHouseholdPage from "./households/CreateHouseholdPage";
import HouseholdPage from "./households/HouseholdPage";
import HouseholdsPage from "./households/HouseholdsPage";
import MemberPage from "./households/MemberPage";
import VisitWizard from "./visits/VisitWizard";
import { go, parseHash, type AppTab } from "./lib/hashRoute";

const pages = ["households", "visits", "followUps", "settings"] as const;

export default function App() {
  const { t } = useTranslation();
  const { me, logout } = useAuth();
  const appLock = useAppLock();
  const [route, setRoute] = useState(() => parseHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const currentTab: AppTab =
    route.name === "tab" ? route.tab : "households";

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8 pb-28">
        {route.name === "tab" && route.tab === "households" ? <HouseholdsPage /> : null}
        {route.name === "household-new" ? <CreateHouseholdPage /> : null}
        {route.name === "household" ? <HouseholdPage householdId={route.householdId} /> : null}
        {route.name === "member-new" ? <MemberPage householdId={route.householdId} personId={null} /> : null}
        {route.name === "member" ? (
          <MemberPage householdId={route.householdId} personId={route.personId} />
        ) : null}
        {route.name === "consent" ? <ConsentPage householdId={route.householdId} /> : null}
        {route.name === "visit-new" ? <VisitWizard key={route.householdId} householdId={route.householdId} /> : null}
        {route.name === "tab" && route.tab === "visits" ? (
          <>
            <h1 className="text-3xl font-bold">{t("visits")}</h1>
            <p className="mt-3 text-lg text-slate-700">{t("comingLater")}</p>
          </>
        ) : null}
        {route.name === "tab" && route.tab === "followUps" ? (
          <>
            <h1 className="text-3xl font-bold">{t("followUps")}</h1>
            <p className="mt-3 text-lg text-slate-700">{t("comingLater")}</p>
          </>
        ) : null}
        {route.name === "tab" && route.tab === "settings" && me !== null ? (
          <>
            <h1 className="text-3xl font-bold">{t("settings")}</h1>
            <section className="mt-6 space-y-4 text-lg text-slate-700">
              <p>
                <span className="block font-medium text-slate-900">{t("settingsFullName")}</span>
                {me.full_name}
              </p>
              <p>
                <span className="block font-medium text-slate-900">{t("settingsRole")}</span>
                {t(`role.${me.role}`)}
              </p>
              <button
                type="button"
                onClick={() => {
                  void (appLock ? appLock.requestLogout() : logout());
                }}
                className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
              >
                {t("logout")}
              </button>
            </section>
          </>
        ) : null}
      </main>
      <nav aria-label={t("navigation")} className="fixed inset-x-0 bottom-0 border-t border-slate-300 bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {pages.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => go({ name: "tab", tab: item })}
              aria-current={currentTab === item ? "page" : undefined}
              className={`min-h-16 px-1 text-sm font-semibold sm:text-base ${currentTab === item ? "text-teal-800 underline decoration-2 underline-offset-4" : "text-slate-700"}`}
            >
              {t(item)}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
