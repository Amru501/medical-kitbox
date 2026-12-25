import { api } from "../api/client";
import type { SyncItem, SyncResult } from "./queue";

export async function sendSyncBatch(items: SyncItem[]): Promise<SyncResult[]> {
  const { data, response } = await api.POST("/api/v1/sync", { body: { items } });
  if (!response.ok || !data) throw new Error("sync_unavailable");
  return data.results;
}
