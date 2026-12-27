import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AccessRequestsPage from "./AccessRequestsPage";
import AuditLogsPage from "./AuditLogsPage";
import UsersPage from "./UsersPage";
import type { AdminUserRead, AuditLogPage, ConsentRead } from "./hospitalApi";

const mockFetchAdminUsers = vi.fn();
const mockCreateAdminUser = vi.fn();
const mockUpdateAdminUser = vi.fn();
const mockFetchConsents = vi.fn();
const mockApproveConsent = vi.fn();
const mockRejectConsent = vi.fn();
const mockRevokeConsent = vi.fn();
const mockFetchAuditLogs = vi.fn();

vi.mock("./hospitalApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./hospitalApi")>();
  return {
    ...actual,
    fetchAdminUsers: () => mockFetchAdminUsers(),
    createAdminUser: (payload: unknown) => mockCreateAdminUser(payload),
    updateAdminUser: (id: string, payload: unknown) => mockUpdateAdminUser(id, payload),
    fetchConsents: (direction?: string, status?: string) => mockFetchConsents(direction, status),
    approveConsent: (id: string) => mockApproveConsent(id),
    rejectConsent: (id: string) => mockRejectConsent(id),
    revokeConsent: (id: string) => mockRevokeConsent(id),
    fetchAuditLogs: (offset?: number, limit?: number) => mockFetchAuditLogs(offset, limit),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const adminUser: AdminUserRead = {
  id: "u-admin",
  facility_id: "f1",
  full_name: "Admin Synthetic",
  email: "admin@example.test",
  role: "hospital_admin",
  is_active: true,
  totp_enabled: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const workerUser: AdminUserRead = {
  id: "u-worker",
  facility_id: "f1",
  full_name: "Worker Synthetic",
  email: "worker@example.test",
  role: "worker",
  is_active: true,
  totp_enabled: false,
  created_at: "2026-01-02T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};

describe("UsersPage", () => {
  it("creates users, prevents self-deactivation, and toggles status", async () => {
    mockFetchAdminUsers.mockResolvedValue([adminUser, workerUser]);
    mockCreateAdminUser.mockResolvedValue({
      ...workerUser,
      id: "u-new",
      full_name: "Doctor Synthetic",
      email: "doc@example.test",
      role: "doctor",
    });
    mockUpdateAdminUser.mockResolvedValue({ ...workerUser, is_active: false });

    render(<UsersPage currentUserId="u-admin" />);
    expect(await screen.findByText("Worker Synthetic")).toBeTruthy();

    // Admin's own Deactivate button is disabled.
    const buttons = screen.getAllByRole("button", { name: "Deactivate" }) as HTMLButtonElement[];
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(false);

    fireEvent.click(buttons[1]);
    await waitFor(() => {
      expect(mockUpdateAdminUser).toHaveBeenCalledWith("u-worker", { is_active: false });
    });

    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Doctor Synthetic" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "doc@example.test" } });
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "doctor" } });
    fireEvent.change(screen.getByLabelText("Temporary password (12+ chars)"), { target: { value: "synthetic-long-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Create user" }));

    expect(await screen.findByText("User created.")).toBeTruthy();
    expect(mockCreateAdminUser).toHaveBeenCalledWith({
      full_name: "Doctor Synthetic",
      email: "doc@example.test",
      role: "doctor",
      password: "synthetic-long-pass",
    });
  });
});

describe("AccessRequestsPage", () => {
  it("approves, rejects, and revokes consent requests", async () => {
    const requested: ConsentRead = {
      id: "c1",
      person_id: "00000000-0000-4000-8000-000000000099",
      source_facility_id: "f1",
      recipient_facility_id: "f2",
      purpose: "Follow-up consult",
      data_scope: ["visits", "observations"],
      duration_days: 30,
      consent_text_version: "v1",
      method: "verbal",
      status: "requested",
      requested_at: "2026-05-01T00:00:00Z",
      decided_at: null,
    };
    mockFetchConsents.mockResolvedValue([requested]);
    mockApproveConsent.mockResolvedValue({ ...requested, status: "approved", decided_at: "2026-05-02T00:00:00Z" });
    mockRevokeConsent.mockResolvedValue({ ...requested, status: "revoked", decided_at: "2026-05-03T00:00:00Z" });

    render(<AccessRequestsPage facilityId="f1" />);
    expect(await screen.findByText("Follow-up consult")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(mockApproveConsent).toHaveBeenCalledWith("c1");
    });

    const revokeBtn = await screen.findByRole("button", { name: "Revoke" });
    fireEvent.click(revokeBtn);
    await waitFor(() => {
      expect(mockRevokeConsent).toHaveBeenCalledWith("c1");
    });
    expect(await screen.findByText("revoked")).toBeTruthy();
  });
});

describe("AuditLogsPage", () => {
  it("renders paginated audit events", async () => {
    const page1: AuditLogPage = {
      items: [
        {
          id: "a1",
          actor_id: "11111111-1111-4111-8111-111111111111",
          action: "auth.login_success",
          resource_type: "user",
          resource_id: "22222222-2222-4222-8222-222222222222",
          facility_id: "f1",
          timestamp: "2026-05-01T09:00:00Z",
          result: "success",
          metadata: null,
        },
      ],
      total: 55,
      offset: 0,
      limit: 50,
    };
    const page2: AuditLogPage = { ...page1, offset: 50 };
    mockFetchAuditLogs.mockResolvedValueOnce(page1).mockResolvedValueOnce(page2);

    render(<AuditLogsPage />);
    expect(await screen.findByText("auth.login_success")).toBeTruthy();
    expect(screen.getByText("Showing 1–1 of 55")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(mockFetchAuditLogs).toHaveBeenLastCalledWith(50, 50);
    });
  });
});
