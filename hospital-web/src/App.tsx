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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="sticky top-0 z-10 border-b border-[#e6e4df] bg-[#faf9f6]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">
              Smart Medical Kitbox
            </p>
            <span className="rounded-full border border-[#e6e4df] bg-white px-2.5 py-0.5 text-xs font-medium text-[#666562]">
              {ROLE_LABELS[user.role] ?? user.role}
            </span>
          </div>
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1 rounded-full bg-[#f2f1ed] p-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={activePage === item.id ? "page" : undefined}
                onClick={() => goToTab(item.id)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                  activePage === item.id
                    ? "bg-white text-[#0a0a0a] shadow-xs"
                    : "text-[#666562] hover:text-[#0a0a0a]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10">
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
          <section className="max-w-lg space-y-6">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">Settings</h1>
              <p className="mt-1.5 text-sm text-[#666562]">Your account details for this portal.</p>
            </div>
            <div className="space-y-4 rounded-2xl border border-[#e6e4df] bg-white p-6 text-sm">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-[#666562]">Name</p>
                <p className="mt-1 text-base font-medium text-[#0a0a0a]">{user.full_name}</p>
              </div>
              <div className="border-t border-[#e6e4df] pt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-[#666562]">Role</p>
                <p className="mt-1 text-base font-medium text-[#0a0a0a]">{ROLE_LABELS[user.role] ?? user.role}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => { void logout(); }}
              className="min-h-11 rounded-full bg-[#0a0a0a] px-6 text-sm font-medium text-white transition hover:bg-[#262626]"
            >
              Log out
            </button>
          </section>
        ) : null}
      </main>
    </div>
  );
}
