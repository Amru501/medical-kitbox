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
import { SyncStatusBar } from "./ui/SyncStatusBar";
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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="sticky top-0 z-10 border-b border-[#e6e4df] bg-[#faf9f6]/95 px-5 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">{t("appName")}</p>
          <span className="rounded-full border border-[#e6e4df] bg-white px-2.5 py-0.5 text-xs font-medium text-[#666562]">
            Field App
          </span>
        </div>
      </header>
      {appLock?.repository ? (
        <SyncStatusBar repository={appLock.repository} syncNow={appLock.syncNow} />
      ) : null}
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
            <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("visits")}</h1>
            <p className="mt-2 text-lg text-[#666562]">{t("comingLater")}</p>
          </>
        ) : null}
        {route.name === "tab" && route.tab === "followUps" ? (
          <>
            <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("followUps")}</h1>
            <p className="mt-2 text-lg text-[#666562]">{t("comingLater")}</p>
          </>
        ) : null}
        {route.name === "tab" && route.tab === "settings" && me !== null ? (
          <>
            <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("settings")}</h1>
            <section className="mt-6 space-y-5">
              <div className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-5 text-base">
                <div>
                  <span className="block text-xs font-medium uppercase tracking-wide text-[#666562]">
                    {t("settingsFullName")}
                  </span>
                  <span className="mt-1 block text-lg font-medium text-[#0a0a0a]">{me.full_name}</span>
                </div>
                <div className="border-t border-[#efede8] pt-4">
                  <span className="block text-xs font-medium uppercase tracking-wide text-[#666562]">
                    {t("settingsRole")}
                  </span>
                  <span className="mt-1 block text-lg font-medium text-[#0a0a0a]">{t(`role.${me.role}`)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  void (appLock ? appLock.requestLogout() : logout());
                }}
                className="min-h-16 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626]"
              >
                {t("logout")}
              </button>
            </section>
          </>
        ) : null}
      </main>
      <nav aria-label={t("navigation")} className="fixed inset-x-0 bottom-0 border-t border-[#e6e4df] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1 px-2 py-1.5">
          {pages.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => go({ name: "tab", tab: item })}
              aria-current={currentTab === item ? "page" : undefined}
              className={`min-h-14 rounded-full px-1 text-sm font-medium transition sm:text-base ${
                currentTab === item
                  ? "bg-[#f2f1ed] font-semibold text-[#0a0a0a]"
                  : "text-[#666562] hover:text-[#0a0a0a]"
              }`}
            >
              {t(item)}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
