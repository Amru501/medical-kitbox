import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import PersonStatusForm, { validateStatusForm } from "./PersonStatusForm";

afterEach(cleanup);

test("validateStatusForm requires a status and a date", () => {
  expect(validateStatusForm({}).status).toBe("required");
  expect(validateStatusForm({ status: "moved" }).status_date).toBe("required");
  expect(validateStatusForm({ status: "moved", status_date: "2025-04-03" })).toEqual({});
});

test("asks for confirmation before changing status", () => {
  const onConfirm = vi.fn();
  render(<PersonStatusForm saving={false} onConfirm={onConfirm} />);
  fireEvent.click(screen.getByLabelText("Moved away"));
  fireEvent.change(screen.getByLabelText("Date this happened"), { target: { value: "2025-04-03" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(onConfirm).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent?.includes("Moved away")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Confirm status change" }));
  expect(onConfirm).toHaveBeenCalledWith({ status: "moved", status_date: "2025-04-03" });
});
