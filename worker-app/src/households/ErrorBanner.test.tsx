import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import "../i18n";
import { ApiError, NetworkError, throwIfApiFailed } from "../api/errors";
import { ErrorBanner } from "../ui/ErrorBanner";

afterEach(cleanup);

test("shows a plain-language retry for network errors", () => {
  render(<ErrorBanner error={new NetworkError()} onRetry={() => undefined} />);
  expect(screen.getByRole("alert").textContent).toContain("Could not reach the server");
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

test("shows the server message for a wrong or expired email code", () => {
  render(<ErrorBanner error={new ApiError(400, "Invalid or expired verification code")} />);
  expect(screen.getByRole("alert").textContent).toBe(
    "That code is wrong or has expired. Request a new code.",
  );
});

test("shows the wait message for a rate-limited code request", () => {
  render(<ErrorBanner error={new ApiError(429, "Please wait before requesting another code")} />);
  expect(screen.getByRole("alert").textContent).toBe("Wait a minute before requesting another code.");
});

test("shows validation types without displaying submitted values", () => {
  let error: unknown;
  try {
    throwIfApiFailed(new Response(null, { status: 422 }), {
      detail: [{ type: "model_attributes_type", msg: "Input should be a valid dictionary", input: "private value" }],
    });
  } catch (caught) {
    error = caught;
  }
  render(<ErrorBanner error={error} />);
  expect(screen.getByRole("alert").textContent).toContain("model_attributes_type (string)");
  expect(screen.getByRole("alert").textContent).not.toContain("private value");
});
