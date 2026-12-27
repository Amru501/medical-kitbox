import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "./AuthContext";
import { LoginError } from "./LoginError";
import LoginPage from "./LoginPage";

const mockLogin = vi.fn();
vi.mock("./session", () => ({
  login: (...args: unknown[]) => mockLogin(...args),
  logout: vi.fn(async () => {}),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("LoginPage TOTP flow", () => {
  it("moves to the TOTP step when MFA is required and submits the 6-digit code", async () => {
    mockLogin
      .mockRejectedValueOnce(new LoginError("mfa_required"))
      .mockRejectedValueOnce(new LoginError("mfa_invalid"))
      .mockResolvedValueOnce({
        id: "00000000-0000-4000-8000-000000000001",
        full_name: "Dr. Synthetic",
        email: "doctor@example.test",
        role: "doctor",
        facility_id: "00000000-0000-4000-8000-000000000002",
        is_active: true,
      });

    render(<AuthProvider><LoginPage /></AuthProvider>);

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "doctor@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic-pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "Two-factor verification" })).toBeTruthy();

    // Non-6-digit code is rejected client-side without calling login again.
    fireEvent.change(screen.getByLabelText("6-digit authenticator code"), { target: { value: "12a3" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(mockLogin).toHaveBeenCalledTimes(1);

    // Wrong 6-digit code clears the input and shows an error.
    fireEvent.change(screen.getByLabelText("6-digit authenticator code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("incorrect");
    });

    // Valid code submits email, password, and TOTP code.
    fireEvent.change(screen.getByLabelText("6-digit authenticator code"), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and sign in" }));
    await waitFor(() => {
      expect(mockLogin).toHaveBeenLastCalledWith("doctor@example.test", "synthetic-pw", "654321");
    });
  });

  it("allows returning to the credentials step from TOTP", async () => {
    mockLogin.mockRejectedValueOnce(new LoginError("mfa_required"));
    render(<AuthProvider><LoginPage /></AuthProvider>);

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "admin@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByRole("heading", { name: "Two-factor verification" });
    fireEvent.click(screen.getByRole("button", { name: "Use a different account" }));
    expect(screen.getByRole("heading", { name: "Hospital staff sign in" })).toBeTruthy();
  });
});
