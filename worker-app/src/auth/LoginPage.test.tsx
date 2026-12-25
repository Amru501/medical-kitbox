import { fireEvent, render, screen, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import { LoginError, type LoginErrorCode } from "./LoginError";

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    status: "signedOut" as const,
    me: null,
    login: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("./useAuth", () => ({
  useAuth: () => mockAuth,
}));

import LoginPage from "./LoginPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "worker@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "synthetic-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

test("submit is disabled while login is in progress", async () => {
  let finishLogin: () => void = () => {};
  mockAuth.login.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishLogin = resolve;
      }),
  );
  render(<LoginPage />);
  fillAndSubmit();
  const submit = await screen.findByRole("button", { name: "Signing in…" });
  expect(submit.hasAttribute("disabled")).toBe(true);
  finishLogin();
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Sign in" }).hasAttribute("disabled")).toBe(false);
  });
});

const errorCases: { code: LoginErrorCode; message: string }[] = [
  { code: "invalid", message: "Email or password is incorrect." },
  { code: "locked", message: "This account is temporarily locked. Try again later." },
  { code: "network", message: "Could not reach the server. Check the connection and try again." },
  { code: "not_worker", message: "This app is only for field workers." },
  { code: "unknown", message: "Sign-in failed. Try again." },
];

for (const { code, message } of errorCases) {
  test(`shows the ${code} login error`, async () => {
    mockAuth.login.mockRejectedValueOnce(new LoginError(code));
    render(<LoginPage />);
    fillAndSubmit();
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });
}
