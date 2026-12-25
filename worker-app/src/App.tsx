import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./auth/useAuth";

const pages = ["households", "visits", "followUps", "settings"] as const;
type Page = (typeof pages)[number];

export default function App() {
  const { t } = useTranslation();
  const { me, logout } = useAuth();
  const [page, setPage] = useState<Page>("households");

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8 pb-28">
        <h1 className="text-3xl font-bold">{t(page)}</h1>
        {page === "settings" && me !== null ? (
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
                void logout();
              }}
              className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white"
            >
              {t("logout")}
            </button>
          </section>
        ) : (
          <p className="mt-3 text-lg text-slate-700">{t("comingLater")}</p>
        )}
      </main>
      <nav aria-label={t("navigation")} className="fixed inset-x-0 bottom-0 border-t border-slate-300 bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-2xl grid-cols-4">
          {pages.map((item) => (
            <button key={item} type="button" onClick={() => setPage(item)}
              aria-current={page === item ? "page" : undefined}
              className={`min-h-16 px-1 text-sm font-semibold sm:text-base ${page === item ? "text-teal-800 underline decoration-2 underline-offset-4" : "text-slate-700"}`}>
              {t(item)}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
