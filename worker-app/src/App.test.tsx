import { fireEvent, render, screen, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import "./i18n";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    status: "signedIn" as const,
    me: {
      id: "00000000-0000-4000-8000-000000000001",
      full_name: "Synthetic Field Worker",
      email: "worker@example.test",
      role: "worker" as const,
      facility_id: "00000000-0000-4000-8000-000000000002",
      is_active: true,
    },
    login: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("./auth/useAuth", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("./households/householdApi", () => ({
  fetchAllHouseholds: vi.fn(async () => []),
}));

import App from "./App";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.clearAllMocks();
});

beforeEach(() => {
  mockAuth.status = "signedIn";
  window.location.hash = "";
});

test("navigation opens each placeholder page", async () => {
  render(<App />);
  await waitFor(() => {
    expect(screen.getByRole("heading", { name: "Households" })).toBeTruthy();
  });
  fireEvent.click(screen.getByRole("button", { name: "Visits" }));
  expect(await screen.findByRole("heading", { name: "Visits" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Follow-ups" }));
  expect(await screen.findByRole("heading", { name: "Follow-ups" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(await screen.findByRole("heading", { name: "Settings" })).toBeTruthy();
});

test("settings shows the signed-in worker name, role, and logs out", () => {
  window.location.hash = "#/settings";
  render(<App />);
  expect(screen.getByText("Synthetic Field Worker")).toBeTruthy();
  expect(screen.getByText("Field worker")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(mockAuth.logout).toHaveBeenCalledTimes(1);
});
