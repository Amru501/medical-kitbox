import createClient from "openapi-fetch";
import { authedFetch } from "../auth/session";
import type { paths } from "./schema";

const baseUrl = import.meta.env.VITE_API_URL;
if (!baseUrl) {
  throw new Error("VITE_API_URL must be configured.");
}

// Capacitor's native HTTP bridge handles a Request stream differently from a
// string body. Forward JSON as text so Android sends the same JSON bytes.
async function forwardApiRequest(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const contentType = request.headers.get("Content-Type") ?? "";
  if (request.body && contentType.toLowerCase().includes("application/json")) {
    return authedFetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: await request.text(),
      signal: request.signal,
    });
  }
  return authedFetch(request);
}

export const api = createClient<paths>({ baseUrl, fetch: forwardApiRequest });

