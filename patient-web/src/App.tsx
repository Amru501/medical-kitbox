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
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="sticky top-0 z-10 border-b border-[#e6e4df] bg-[#faf9f6]/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <p className="text-lg font-semibold tracking-tight text-[#0a0a0a]">My Family Health</p>
          <button
            type="button"
            onClick={() => signOut()}
            className="min-h-11 rounded-full border border-[#d6d4ce] bg-white px-5 text-base font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-10">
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
