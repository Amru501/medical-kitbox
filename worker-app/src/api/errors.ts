export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly validationHint?: string;

  constructor(status: number, detail: string, validationHint?: string) {
    super(detail || "request_failed");
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.validationHint = validationHint;
  }
}

// Report the shape of a validation failure without exposing submitted values.
function validationShape(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || !("detail" in body)) return undefined;
  const detail = (body as { detail: unknown }).detail;
  if (!Array.isArray(detail)) return undefined;
  const hints = detail.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("type" in item)) return [];
    const type = (item as { type: unknown }).type;
    if (typeof type !== "string" || !/^[a-z0-9_]{1,64}$/.test(type)) return [];
    const input = (item as { input?: unknown }).input;
    const shape = input === null ? "null" : Array.isArray(input) ? "array" : typeof input;
    return [`${type} (${shape})`];
  });
  return hints.length ? [...new Set(hints)].join(", ") : undefined;
}

export class NetworkError extends Error {
  constructor() {
    super("network");
    this.name = "NetworkError";
  }
}

function detailFromBody(body: unknown): string {
  if (typeof body === "string") {
    return body;
  }
  if (body === null || typeof body !== "object") {
    return "";
  }
  if (!("detail" in body)) {
    return "";
  }
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") {
    return detail;
  }
  if (!Array.isArray(detail)) {
    return "";
  }
  return detail
    .map((item) => {
      if (item === null || typeof item !== "object" || !("msg" in item)) {
        return "";
      }
      const message = String((item as { msg: unknown }).msg);
      const loc = (item as { loc?: unknown }).loc;
      const field =
        Array.isArray(loc) ? loc.filter((part) => part !== "body" && typeof part === "string").join(" ") : "";
      return field ? `${field}: ${message}` : message;
    })
    .filter(Boolean)
    .join(". ");
}

export function throwIfApiFailed(response: Response, body: unknown): void {
  if (response.ok) {
    return;
  }
  throw new ApiError(response.status, detailFromBody(body), response.status === 422 ? validationShape(body) : undefined);
}

export async function runApi<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ApiError || error instanceof NetworkError) {
      throw error;
    }
    if (error instanceof TypeError) {
      throw new NetworkError();
    }
    throw error;
  }
}

export type ServerMessageKey =
  | "network"
  | "rateLimit"
  | "emailCodeInvalid"
  | "emailMissing"
  | "headUnverified"
  | "headNotActive"
  | "notFound"
  | "unknown";

export function serverMessageKey(error: unknown): ServerMessageKey {
  if (error instanceof NetworkError) {
    return "network";
  }
  if (!(error instanceof ApiError)) {
    return "unknown";
  }
  if (error.status === 429) {
    return "rateLimit";
  }
  const detail = error.detail;
  if (detail === "Invalid or expired verification code") {
    return "emailCodeInvalid";
  }
  if (detail === "Person has no email address") {
    return "emailMissing";
  }
  if (detail === "Head email must be verified first") {
    return "headUnverified";
  }
  if (detail === "Only an active person can be head") {
    return "headNotActive";
  }
  if (detail === "Person not found" || detail === "Person not found in household") {
    return "notFound";
  }
  return "unknown";
}

export function serverMessageFallback(error: unknown): string {
  if (error instanceof ApiError && error.detail) {
    return error.detail;
  }
  return "";
}
