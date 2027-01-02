import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestEmailLink, signInWithGoogle, verifyEmailLink } from "./session";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (options: { client_id: string; callback: (res: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

function readTokenFromHash(): string | null {
  const hash = window.location.hash;
  if (!hash.startsWith("#token=")) return null;
  const token = hash.slice("#token=".length).trim();
  return token || null;
}

export default function LoginPage({
  onSignedIn,
  timedOutMessage,
}: {
  onSignedIn: () => void;
  timedOutMessage: string | null;
}) {
  const [email, setEmail] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleButtonRef = useRef<HTMLDivElement | null>(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  // Handle one-time email sign-in link in the URL fragment and clear it immediately.
  useEffect(() => {
    const token = readTokenFromHash();
    if (!token) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setBusy(true);
    setError(null);
    void verifyEmailLink(token)
      .then(() => onSignedIn())
      .catch((err) => setError(err instanceof Error ? err.message : "Could not sign in."))
      .finally(() => setBusy(false));
  }, [onSignedIn]);

  // Render Google Identity Services button when configured.
  useEffect(() => {
    if (!googleClientId || !googleButtonRef.current || !window.google?.accounts?.id) return;
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: (res) => {
        setBusy(true);
        setError(null);
        void signInWithGoogle(res.credential)
          .then(() => onSignedIn())
          .catch((err) => setError(err instanceof Error ? err.message : "Google sign-in failed."))
          .finally(() => setBusy(false));
      },
    });
    window.google.accounts.id.renderButton(googleButtonRef.current, {
      theme: "outline",
      size: "large",
      width: 300,
    });
  }, [googleClientId, onSignedIn]);

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLinkSent(false);
    setBusy(true);
    try {
      await requestEmailLink(email.trim());
      setLinkSent(true);
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send link.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-[#e6e4df] bg-[#faf9f6]">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4">
          <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">My Family Health</p>
          <span className="rounded-full border border-[#e6e4df] bg-white px-3 py-1 text-xs font-medium text-[#666562]">
            Family Portal
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-5 py-12">
        <div className="mb-8 text-center">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-[#0a0a0a] sm:text-4xl">
            My family health records
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#666562]">
            For the head of the household. Sign in to see visits and readings for your family.
          </p>
        </div>

        <div className="soft-aura rounded-3xl border border-[#e6e4df] p-5 sm:p-7">
          <div className="space-y-6 rounded-2xl border border-[#e6e4df]/80 bg-white/95 p-6 shadow-xs backdrop-blur sm:p-7">
            {timedOutMessage ? (
              <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-base font-medium text-amber-900">
                {timedOutMessage}
              </p>
            ) : null}

            {error ? (
              <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-base font-medium text-red-900">
                {error}
              </p>
            ) : null}

            <section aria-labelledby="google-signin-heading" className="space-y-3 border-b border-[#efede8] pb-6">
              <h2 id="google-signin-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
                Option 1: Sign in with Google
              </h2>
              {googleClientId ? (
                <div ref={googleButtonRef} aria-label="Sign in with Google" />
              ) : (
                <p className="rounded-2xl border border-[#e6e4df] bg-[#faf9f6] p-4 text-base text-[#666562]">
                  Google sign-in is not turned on yet. Use the email link below to sign in.
                </p>
              )}
            </section>

            <section aria-labelledby="email-link-heading" className="space-y-4">
              <h2 id="email-link-heading" className="text-lg font-semibold tracking-tight text-[#0a0a0a]">
                Option 2: Get a sign-in link by email
              </h2>
              <p className="text-base text-[#666562]">
                Enter your verified household email. We will send a one-time link that works for 10 minutes.
              </p>

              <form onSubmit={(e) => { void handleEmailSubmit(e); }} className="space-y-4">
                <label className="block">
                  <span className="block text-base font-medium text-[#0a0a0a]">Your email address</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1.5 min-h-14 w-full rounded-2xl border border-[#d6d4ce] bg-white px-4 text-lg text-[#0a0a0a]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-14 w-full rounded-full bg-[#0a0a0a] px-6 text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                >
                  {busy ? "Please wait…" : "Send sign-in link"}
                </button>
              </form>

              {linkSent ? (
                <p role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-base font-medium text-emerald-950">
                  If this email matches a verified household head, a sign-in link has been sent. Please check your inbox.
                </p>
              ) : null}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
