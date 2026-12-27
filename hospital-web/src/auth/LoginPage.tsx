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
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
      <main className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wide text-teal-800 uppercase">
          Smart Medical Kitbox
        </p>
        <h1 className="mt-2 text-2xl font-bold">
          {step === "credentials" ? "Hospital staff sign in" : "Two-factor verification"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {step === "credentials"
            ? "Sign in with your doctor or hospital admin account."
            : "Enter the 6-digit TOTP code from your authenticator app."}
        </p>

        <form className="mt-6 space-y-4" onSubmit={(e) => { void handleSubmit(e); }} noValidate>
          {step === "credentials" ? (
            <>
              <label className="block">
                <span className="block text-sm font-medium text-slate-900">Email</span>
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3 text-base"
                />
              </label>
              <label className="block">
                <span className="block text-sm font-medium text-slate-900">Password</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3 text-base"
                />
              </label>
            </>
          ) : (
            <label className="block">
              <span className="block text-sm font-medium text-slate-900">6-digit authenticator code</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3 text-lg tracking-widest"
              />
            </label>
          )}

          {error ? (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="min-h-11 w-full rounded-md bg-teal-800 px-4 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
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
                setTotpCode("");
                setError(null);
              }}
              className="min-h-11 w-full rounded-md border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Use a different account
            </button>
          ) : null}
        </form>
      </main>
    </div>
  );
}
