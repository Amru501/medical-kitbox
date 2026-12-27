import { useState } from "react";
import { useAuth } from "./auth/AuthContext";
import LoginPage from "./auth/LoginPage";
import AccessRequestsPage from "./hospital/AccessRequestsPage";
import AuditLogsPage from "./hospital/AuditLogsPage";
import DashboardPage from "./hospital/DashboardPage";
import HouseholdPage from "./hospital/HouseholdPage";
import HouseholdsPage from "./hospital/HouseholdsPage";
import PersonPage from "./hospital/PersonPage";
import UsersPage from "./hospital/UsersPage";
import VisitQueuePage from "./hospital/VisitQueuePage";
import VisitReviewPage from "./hospital/VisitReviewPage";
import type { HouseholdStatusFilter, PersonRead } from "./hospital/hospitalApi";
import { canAccessPage, navItemsForRole, type NavPage } from "./navigation";

const ROLE_LABELS: Record<string, string> = {
  doctor: "Doctor",
  hospital_admin: "Hospital admin",
};

export default function App() {
  const { user, logout } = useAuth();
  const [page, setPage] = useState<NavPage>("dashboard");
  const [householdStatusFilter, setHouseholdStatusFilter] = useState<HouseholdStatusFilter>("all");
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<PersonRead | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);

  if (!user) {
    return <LoginPage />;
  }

  const navItems = navItemsForRole(user.role);
  const activePage: NavPage = canAccessPage(user.role, page) ? page : "dashboard";

  const goToTab = (next: NavPage) => {
    setPage(next);
    setSelectedHouseholdId(null);
    setSelectedPerson(null);
    setSelectedVisitId(null);
  };

  const openHouseholdsWithStatus = (status: HouseholdStatusFilter) => {
    setHouseholdStatusFilter(status);
    setSelectedHouseholdId(null);
    setSelectedPerson(null);
    setSelectedVisitId(null);
    setPage("households");
  };

  const openVisitReview = (visitId: string) => {
    if (!canAccessPage(user.role, "visits")) return;
    setSelectedVisitId(visitId);
    setPage("visits");
  };

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-teal-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div>
            <p className="text-lg font-semibold">Smart Medical Kitbox</p>
            <p className="text-xs text-teal-100">{ROLE_LABELS[user.role] ?? user.role}</p>
          </div>
          <nav aria-label="Main navigation" className="flex flex-wrap gap-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={activePage === item.id ? "page" : undefined}
                onClick={() => goToTab(item.id)}
                className={`rounded-md px-3 py-2 text-sm font-medium ${
                  activePage === item.id
                    ? "bg-white text-teal-900"
                    : "text-teal-50 hover:bg-teal-800"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8">
        {activePage === "dashboard" ? (
          <DashboardPage onOpenHouseholds={openHouseholdsWithStatus} />
        ) : null}
        {activePage === "households" ? (
          selectedPerson ? (
            <PersonPage
              person={selectedPerson}
              onBack={() => setSelectedPerson(null)}
            />
          ) : selectedHouseholdId ? (
            <HouseholdPage
              householdId={selectedHouseholdId}
              onBack={() => setSelectedHouseholdId(null)}
              onSelectPerson={(person) => setSelectedPerson(person)}
              onSelectVisit={canAccessPage(user.role, "visits") ? openVisitReview : undefined}
            />
          ) : (
            <HouseholdsPage
              initialStatus={householdStatusFilter}
              onSelectHousehold={(householdId) => {
                setSelectedHouseholdId(householdId);
                setSelectedPerson(null);
              }}
            />
          )
        ) : null}
        {activePage === "visits" ? (
          selectedVisitId ? (
            <VisitReviewPage
              visitId={selectedVisitId}
              onBack={() => setSelectedVisitId(null)}
            />
          ) : (
            <VisitQueuePage onSelectVisit={(visitId) => setSelectedVisitId(visitId)} />
          )
        ) : null}
        {activePage === "users" ? (
          <UsersPage currentUserId={user.id} />
        ) : null}
        {activePage === "accessRequests" ? (
          <AccessRequestsPage facilityId={user.facility_id ?? null} />
        ) : null}
        {activePage === "auditLogs" ? (
          <AuditLogsPage />
        ) : null}
        {activePage === "settings" ? (
          <section className="max-w-md space-y-4">
            <h1 className="text-2xl font-bold">Settings</h1>
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-sm">
              <div>
                <p className="font-medium text-slate-500">Name</p>
                <p className="text-base text-slate-900">{user.full_name}</p>
              </div>
              <div>
                <p className="font-medium text-slate-500">Role</p>
                <p className="text-base text-slate-900">{ROLE_LABELS[user.role] ?? user.role}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => { void logout(); }}
              className="min-h-11 rounded-md bg-teal-800 px-5 text-sm font-semibold text-white hover:bg-teal-900"
            >
              Log out
            </button>
          </section>
        ) : null}
      </main>
    </div>
  );
}
