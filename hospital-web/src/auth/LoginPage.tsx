import { useState, type FormEvent } from "react";
import { LoginError, type LoginErrorCode } from "./LoginError";
import { useAuth } from "./AuthContext";

const ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  invalid: "Email or password is incorrect.",
  mfa_required: "Enter the 6-digit authenticator code to continue.",
  mfa_invalid: "That 6-digit code is incorrect. Try again.",
  mfa_enrollment_required: "MFA enrollment is required for this role before signing in.",
  locked: "This account is temporarily locked. Try again later.",
  rate_limited: "Too many sign-in attempts. Wait a minute and try again.",
  not_hospital_staff: "This portal is only for doctors and hospital administrators.",
  network: "Could not reach the server. Check your connection and try again.",
  unknown: "Sign-in failed. Try again.",
};

export default function LoginPage() {
  const { login } = useAuth();
  const [step, setStep] = useState<"credentials" | "totp">("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (step === "credentials") {
        await login(email.trim(), password);
      } else {
        if (!/^\d{6}$/.test(totpCode)) {
          setError("Enter a 6-digit code from your authenticator app.");
          return;
        }
        await login(email.trim(), password, totpCode);
      }
      setPassword("");
      setShowPassword(false);
      setTotpCode("");
    } catch (err) {
      if (err instanceof LoginError && err.code === "mfa_required") {
        setStep("totp");
        setTotpCode("");
        setError(ERROR_MESSAGES.mfa_required);
      } else if (err instanceof LoginError) {
        setError(ERROR_MESSAGES[err.code]);
        if (err.code === "mfa_invalid") setTotpCode("");
      } else {
        setError(ERROR_MESSAGES.unknown);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-[#e6e4df] bg-[#faf9f6]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">
            Smart Medical Kitbox
          </p>
          <span className="rounded-full border border-[#e6e4df] bg-white px-3 py-1 text-xs font-medium text-[#666562]">
            Hospital Portal
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-12 lg:py-24">
        <div className="lg:col-span-6">
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight text-[#0a0a0a] sm:text-5xl">
            Calm, clear review for community visits
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-[#666562]">
            Review household health records, verify readings, record clinical follow-ups, and manage facility access in one quiet workspace.
          </p>
        </div>

        <div className="lg:col-span-6">
          <div className="soft-aura rounded-3xl border border-[#e6e4df] p-6 sm:p-8">
            <div className="rounded-2xl border border-[#e6e4df]/80 bg-white/95 p-6 shadow-xs backdrop-blur sm:p-8">
              <p className="text-xs font-medium uppercase tracking-wide text-[#666562]">
                Smart Medical Kitbox
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#0a0a0a]">
                {step === "credentials" ? "Hospital staff sign in" : "Two-factor verification"}
              </h2>
              <p className="mt-1.5 text-sm text-[#666562]">
                {step === "credentials"
                  ? "Sign in with your doctor or hospital admin account."
                  : "Enter the 6-digit TOTP code from your authenticator app."}
              </p>

              <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
                {step === "credentials" ? (
                  <>
                    <label className="block">
                      <span className="block text-sm font-medium text-[#0a0a0a]">Email</span>
                      <input
                        type="email"
                        autoComplete="username"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1.5 min-h-11 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-base text-[#0a0a0a] placeholder:text-[#9a9893]"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-sm font-medium text-[#0a0a0a]">Password</span>
                      <div className="relative mt-1.5">
                        <input
                          type={showPassword ? "text" : "password"}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="min-h-11 w-full rounded-xl border border-[#d6d4ce] bg-white pl-3.5 pr-11 text-base text-[#0a0a0a]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          aria-pressed={showPassword}
                          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-[#666562] transition hover:text-[#0a0a0a]"
                        >
                          {showPassword ? (
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
                              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
                              <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                              <line x1="1" y1="1" x2="23" y2="23" />
                            </svg>
                          ) : (
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </label>
                  </>
                ) : (
                  <label className="block">
                    <span className="block text-sm font-medium text-[#0a0a0a]">6-digit authenticator code</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-lg tracking-widest text-[#0a0a0a]"
                    />
                  </label>
                )}

                {error ? (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
                    {error}
                  </p>
                ) : null}

                <div className="flex flex-col gap-2.5 pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-11 w-full rounded-full bg-[#0a0a0a] px-5 text-sm font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
                  >
                    {submitting
                      ? "Signing in…"
                      : step === "credentials"
                        ? "Continue"
                        : "Verify and sign in"}
                  </button>

                  {step === "totp" ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setStep("credentials");
                        setPassword("");
                        setShowPassword(false);
                        setTotpCode("");
                        setError(null);
                      }}
                      className="min-h-11 w-full rounded-full border border-[#d6d4ce] bg-white px-5 text-sm font-medium text-[#111111] transition hover:bg-[#f3f2ee]"
                    >
                      Use a different account
                    </button>
                  ) : null}
                </div>
              </form>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
