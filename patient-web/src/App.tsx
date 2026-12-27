import { useCallback, useEffect, useState } from "react";
import LoginPage from "./auth/LoginPage";
import { clearPatientSession, IDLE_TIMEOUT_MS, isPatientSessionActive } from "./auth/session";
import FamilyPage from "./patient/FamilyPage";
import PersonVisitsPage from "./patient/PersonVisitsPage";
import type { PatientMemberSummary } from "./patient/patientApi";

export default function App() {
  const [signedIn, setSignedIn] = useState(() => isPatientSessionActive());
  const [selectedMember, setSelectedMember] = useState<PatientMemberSummary | null>(null);
  const [timedOutMessage, setTimedOutMessage] = useState<string | null>(null);

  const signOut = useCallback((reason?: string) => {
    clearPatientSession();
    setSelectedMember(null);
    setSignedIn(false);
    setTimedOutMessage(reason ?? null);
  }, []);

  // Automatically sign out after 10 minutes of inactivity or when the token expires.
  useEffect(() => {
    if (!signedIn) return;
    let timer = window.setTimeout(() => {
      signOut("You were signed out because there was no activity for 10 minutes.");
    }, IDLE_TIMEOUT_MS);

    const resetTimer = () => {
      if (!isPatientSessionActive()) {
        signOut("Your session has ended. Please sign in again.");
        return;
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        signOut("You were signed out because there was no activity for 10 minutes.");
      }, IDLE_TIMEOUT_MS);
    };

    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    for (const ev of events) window.addEventListener(ev, resetTimer, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, resetTimer);
    };
  }, [signedIn, signOut]);

  if (!signedIn) {
    return (
      <LoginPage
        timedOutMessage={timedOutMessage}
        onSignedIn={() => {
          setTimedOutMessage(null);
          setSignedIn(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-900 text-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <p className="text-xl font-bold">My Family Health</p>
          <button
            type="button"
            onClick={() => signOut()}
            className="min-h-12 rounded-lg border border-teal-200 px-4 text-base font-semibold text-white hover:bg-teal-800"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-8">
        {selectedMember ? (
          <PersonVisitsPage
            member={selectedMember}
            onBack={() => setSelectedMember(null)}
            onSessionExpired={() => signOut("Your session has ended. Please sign in again.")}
          />
        ) : (
          <FamilyPage
            onSelectMember={(member) => setSelectedMember(member)}
            onSessionExpired={() => signOut("Your session has ended. Please sign in again.")}
          />
        )}
      </main>
    </div>
  );
}
