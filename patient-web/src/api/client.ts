import createClient from "openapi-fetch";
import { patientFetch } from "../auth/session";
import type { paths } from "./schema";

const baseUrl = import.meta.env.VITE_API_URL;
if (!baseUrl) {
  throw new Error("VITE_API_URL must be configured.");
}

export const api = createClient<paths>({ baseUrl, fetch: patientFetch });
