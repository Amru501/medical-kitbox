import { fireEvent, render, screen, cleanup } from "@testing-library/react";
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

import App from "./App";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeEach(() => {
  mockAuth.status = "signedIn";
});

test("navigation opens each placeholder page", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: "Households" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Visits" }));
  expect(screen.getByRole("heading", { name: "Visits" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Follow-ups" }));
  expect(screen.getByRole("heading", { name: "Follow-ups" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
});

test("settings shows the signed-in worker name, role, and logs out", () => {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  expect(screen.getByText("Synthetic Field Worker")).toBeTruthy();
  expect(screen.getByText("Field worker")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Log out" }));
  expect(mockAuth.logout).toHaveBeenCalledTimes(1);
});
