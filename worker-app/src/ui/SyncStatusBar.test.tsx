import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import type { LocalRepository } from "../db/repository";
import type { QueueEntry } from "../sync/queue";
import { SyncStatusBar } from "./SyncStatusBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleEntries: QueueEntry[] = [
  {
    item: {
      client_id: "00000000-0000-4000-8000-000000000001",
      client_timestamp: "2026-05-01T10:00:00Z",
      operation: "create",
      kind: "household",
      data: { house_name: "Test A", building_number: "1", village_or_ward: "Ward 1" },
    },
    state: "Synced",
    attempts: 1,
    serverId: "00000000-0000-4000-9000-000000000001",
    receivedAt: "2026-05-01T10:05:00Z",
  },
  {
    item: {
      client_id: "00000000-0000-4000-8000-000000000002",
      client_timestamp: "2026-05-01T10:06:00Z",
      operation: "create",
      kind: "household",
      data: { house_name: "Test B", building_number: "2", village_or_ward: "Ward 1" },
    },
    state: "Queued",
    attempts: 0,
  },
  {
    item: {
      client_id: "00000000-0000-4000-8000-000000000003",
      client_timestamp: "2026-05-01T10:07:00Z",
      operation: "create",
      kind: "household",
      data: { house_name: "Test C", building_number: "3", village_or_ward: "Ward 1" },
    },
    state: "Failed",
    attempts: 1,
    failure: "network",
    retryAt: Date.now() + 60_000,
  },
];

test("SyncStatusBar shows counts, last synced, plain-language failure, Sync now, and Retry", async () => {
  let entries = [...sampleEntries];
  const list = vi.fn(async () => entries);
  const put = vi.fn(async (updates: QueueEntry[]) => {
    const byId = new Map(entries.map((e) => [e.item.client_id, e]));
    for (const u of updates) byId.set(u.item.client_id, u);
    entries = [...byId.values()];
  });
  const syncNow = vi.fn(async () => {});
  const repo = { list, put } as unknown as LocalRepository;

  render(<SyncStatusBar repository={repo} syncNow={syncNow} />);

  expect(await screen.findByText("1 queued")).toBeTruthy();
  expect(screen.getByText("1 failed")).toBeTruthy();
  expect(screen.getByText(/Last synced/)).toBeTruthy();
  expect(screen.getByText(/Could not reach the server/)).toBeTruthy();
  // Never leak house names or payloads in the status bar.
  expect(screen.queryByText(/Test A|Test B|Test C/)).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Sync now" }));
  await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => {
    expect(put).toHaveBeenCalledTimes(1);
    expect(syncNow).toHaveBeenCalledTimes(2);
  });
  expect(put).toHaveBeenCalledWith([
    expect.objectContaining({ state: "Queued", retryAt: undefined }),
  ]);
});
