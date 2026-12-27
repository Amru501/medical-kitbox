import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { canAccessPage, navItemsForRole } from "./navigation";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    user: null as {
      id: string;
      full_name: string;
      email: string;
      role: "doctor" | "hospital_admin" | "worker" | "system_operator";
      facility_id: string | null;
      is_active: boolean;
    } | null,
    login: vi.fn(),
    logout: vi.fn(async () => {}),
  },
}));

vi.mock("./auth/AuthContext", () => ({
  useAuth: () => mockAuth,
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

vi.mock("./hospital/hospitalApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./hospital/hospitalApi")>();
  return {
    ...actual,
    fetchDashboardCounts: vi.fn(async () => ({ pending: 3, reviewed: 1, needs_follow_up: 1 })),
    fetchAllHouseholds: vi.fn(async () => []),
    fetchAllHospitalVisits: vi.fn(async () => []),
  };
});

afterEach(() => {
  cleanup();
  mockAuth.user = null;
  vi.clearAllMocks();
});

describe("role-based navigation", () => {
  it("shows Visits for doctor and Users + Audit logs for hospital_admin", () => {
    expect(navItemsForRole("doctor").map((i) => i.id)).toEqual([
      "dashboard",
      "households",
      "visits",
      "accessRequests",
      "settings",
    ]);
    expect(navItemsForRole("hospital_admin").map((i) => i.id)).toEqual([
      "dashboard",
      "households",
      "users",
      "accessRequests",
      "auditLogs",
      "settings",
    ]);
    expect(canAccessPage("doctor", "auditLogs")).toBe(false);
    expect(canAccessPage("doctor", "users")).toBe(false);
    expect(canAccessPage("hospital_admin", "visits")).toBe(false);
  });

  it("renders role-specific navigation and navigates from dashboard card to filtered households", async () => {
    mockAuth.user = {
      id: "00000000-0000-4000-8000-000000000001",
      full_name: "Dr. Synthetic",
      email: "doctor@example.test",
      role: "doctor",
      facility_id: "00000000-0000-4000-8000-000000000002",
      is_active: true,
    };

    render(<App />);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Visits" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Audit logs" })).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /Pending review/i }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Households" })).toBeTruthy();
    });
    expect((screen.getByLabelText("Review status") as HTMLSelectElement).value).toBe("pending");

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    expect(mockAuth.logout).toHaveBeenCalledTimes(1);
  });

  it("shows Audit logs tab instead of Visits for hospital_admin", async () => {
    mockAuth.user = {
      id: "00000000-0000-4000-8000-000000000003",
      full_name: "Admin Synthetic",
      email: "admin@example.test",
      role: "hospital_admin",
      facility_id: "00000000-0000-4000-8000-000000000002",
      is_active: true,
    };

    render(<App />);
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Audit logs" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Visits" })).toBeNull();
  });
});
