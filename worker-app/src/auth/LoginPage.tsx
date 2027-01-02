import { FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoginError, type LoginErrorCode } from "./LoginError";
import { useAuth } from "./useAuth";

const loginErrorCodes: LoginErrorCode[] = ["invalid", "locked", "network", "not_worker", "unknown"];

function isLoginErrorCode(value: string): value is LoginErrorCode {
  return loginErrorCodes.includes(value as LoginErrorCode);
}

export default function LoginPage() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorCode, setErrorCode] = useState<LoginErrorCode | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorCode(null);
    setLoading(true);
    try {
      await login(email, password);
    } catch (error) {
      if (error instanceof LoginError && isLoginErrorCode(error.code)) {
        setErrorCode(error.code);
      } else {
        setErrorCode("unknown");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[#faf9f6] text-[#0a0a0a]">
      <header className="border-b border-[#e6e4df] bg-[#faf9f6] px-5 py-4">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <p className="text-base font-semibold tracking-tight text-[#0a0a0a]">{t("appName")}</p>
          <span className="rounded-full border border-[#e6e4df] bg-white px-2.5 py-0.5 text-xs font-medium text-[#666562]">
            Field App
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-md px-5 py-10">
        <div className="soft-aura rounded-3xl border border-[#e6e4df] p-5">
          <div className="rounded-2xl border border-[#e6e4df]/80 bg-white/95 p-6 shadow-xs backdrop-blur">
            <h1 className="text-3xl font-semibold tracking-tight text-[#0a0a0a]">{t("loginTitle")}</h1>
            <form className="mt-7 space-y-5" onSubmit={onSubmit}>
              <div>
                <label htmlFor="login-email" className="block text-sm font-medium text-[#0a0a0a]">
                  {t("loginEmail")}
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="mt-1.5 min-h-12 w-full rounded-xl border border-[#d6d4ce] bg-white px-3.5 text-lg text-[#0a0a0a]"
                  required
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-[#0a0a0a]">
                  {t("loginPassword")}
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="min-h-12 w-full rounded-xl border border-[#d6d4ce] bg-white pl-3.5 pr-12 text-lg text-[#0a0a0a]"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-[#666562] transition hover:text-[#0a0a0a]"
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
              </div>
              {errorCode !== null ? (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-base text-red-800">
                  {t(`loginError.${errorCode}`)}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={loading}
                className="min-h-16 w-full rounded-full bg-[#0a0a0a] text-lg font-medium text-white transition hover:bg-[#262626] disabled:opacity-60"
              >
                {loading ? t("loginSubmitting") : t("loginSubmit")}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
