import { useTranslation } from "react-i18next";
import { ApiError, serverMessageFallback, serverMessageKey } from "../api/errors";

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const key = serverMessageKey(error);
  const mapped = t(`apiError.${key}`);
  const fallback = key === "unknown" ? serverMessageFallback(error) : "";
  const message = fallback || mapped;

  return (
    <div className="rounded-md bg-red-50 p-4 text-lg text-red-800" role="alert">
      <p>{message}</p>
      {error instanceof ApiError && error.validationHint ? (
        <p className="mt-2 text-sm">{t("validationDetails", { details: error.validationHint })}</p>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 min-h-16 w-full rounded-md bg-red-800 text-lg font-semibold text-white"
        >
          {t("retry")}
        </button>
      ) : null}
    </div>
  );
}
