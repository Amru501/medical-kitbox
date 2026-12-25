import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    status: "loading" as "loading" | "signedIn" | "signedOut",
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

vi.mock("./useAuth", () => ({
  useAuth: () => mockAuth,
}));

import RouteGuard from "./RouteGuard";

afterEach(() => {
  cleanup();
  window.location.hash = "";
  vi.clearAllMocks();
});

test("shows a spinner while the session is loading", () => {
  mockAuth.status = "loading";
  render(<RouteGuard />);
  expect(screen.getByRole("status").textContent).toBe("Checking your session…");
  expect(screen.queryByLabelText("Email")).toBeNull();
  expect(screen.queryByRole("heading", { name: "Households" })).toBeNull();
});

test("redirects to login when signed out", async () => {
  mockAuth.status = "signedOut";
  window.location.hash = "#/";
  render(<RouteGuard />);
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  await waitFor(() => {
    expect(window.location.hash).toBe("#/login");
  });
});

test("redirects away from login when signed in", async () => {
  mockAuth.status = "signedIn";
  window.location.hash = "#/login";
  render(<RouteGuard />);
  expect(screen.getByRole("heading", { name: "Households" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
  await waitFor(() => {
    expect(window.location.hash).toBe("#/");
  });
});
