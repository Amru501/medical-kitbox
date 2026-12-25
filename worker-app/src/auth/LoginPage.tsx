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
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="bg-teal-800 px-5 py-5 text-white">
        <p className="text-lg font-semibold">{t("appName")}</p>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8">
        <h1 className="text-3xl font-bold">{t("loginTitle")}</h1>
        <form className="mt-8 space-y-5" onSubmit={onSubmit}>
          <div>
            <label htmlFor="login-email" className="block text-lg font-medium">
              {t("loginEmail")}
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2 min-h-12 w-full rounded-md border border-slate-300 bg-white px-3 text-lg"
              required
            />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-lg font-medium">
              {t("loginPassword")}
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2 min-h-12 w-full rounded-md border border-slate-300 bg-white px-3 text-lg"
              required
            />
          </div>
          {errorCode !== null ? (
            <p role="alert" className="text-lg text-red-800">
              {t(`loginError.${errorCode}`)}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={loading}
            className="min-h-16 w-full rounded-md bg-teal-800 text-lg font-semibold text-white disabled:opacity-60"
          >
            {loading ? t("loginSubmitting") : t("loginSubmit")}
          </button>
        </form>
      </main>
    </div>
  );
}
