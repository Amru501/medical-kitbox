import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import { clinicalPolicy } from "./clinicalPolicy";

const { getHousehold, post } = vi.hoisted(() => ({ getHousehold: vi.fn(), post: vi.fn() }));
vi.mock("../households/householdApi", () => ({ getHousehold, createPerson: vi.fn() }));
vi.mock("../api/client", () => ({ api: { POST: post } }));

import VisitWizard from "./VisitWizard";

const original = structuredClone(clinicalPolicy);
afterEach(() => {
  cleanup();
  Object.assign(clinicalPolicy, structuredClone(original));
  vi.clearAllMocks();
});

test("validates a reading, reviews it, and saves the visit", async () => {
  // Synthetic test rules only.
  clinicalPolicy.readings.pulse = { unit: "test-unit", minimum: 1, maximum: 10 };
  clinicalPolicy.urgent = { pulse: { above: 8 } };
  getHousehold.mockResolvedValue({ people: [{ id: "person-1", full_name: "Synthetic member",
    date_of_birth: "1990-01-01", is_pregnant: null, status: "active" }] });
  post.mockResolvedValueOnce({ data: { id: "visit-1" }, response: new Response(null, { status: 201 }) })
    .mockResolvedValueOnce({ data: [], response: new Response(null, { status: 201 }) });
  render(<VisitWizard householdId="house-1" />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Synthetic member" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const pulse = screen.getByLabelText("Pulse · test-unit");
  fireEvent.change(pulse, { target: { value: "11" } });
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  expect(screen.getByRole("alert").textContent).toContain("approved range");
  fireEvent.change(pulse, { target: { value: "9" } });
  expect(screen.getByRole("alert").textContent).toContain("Check this reading");
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  expect(screen.getByText(/Pulse · 9 test-unit/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Go back and edit" }));
  expect((screen.getByLabelText("Pulse · test-unit") as HTMLInputElement).value).toBe("9");
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  fireEvent.click(screen.getByRole("button", { name: "Save visit" }));
  await screen.findByRole("heading", { name: "Visit saved" });
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1].body[0].observations[0]).toMatchObject({
    type: "pulse", value: 9, unit: "test-unit", source: "manual",
  });
  expect(within(screen.getByRole("heading", { name: "Visit saved" }).parentElement!).getByText(/Pulse · 9 test-unit/)).toBeTruthy();
});

test("unconfigured readings are disabled while a visit can continue", async () => {
  getHousehold.mockResolvedValue({ people: [{ id: "person-1", full_name: "Synthetic member",
    date_of_birth: "1990-01-01", is_pregnant: null, status: "active" }] });
  render(<VisitWizard householdId="house-1" />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Synthetic member" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect((screen.getByLabelText("Pulse · Unit pending") as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  await waitFor(() => expect(screen.getByText("No readings entered.")).toBeTruthy());
});

test("shows a server reading error beside the field and resumes the saved visit", async () => {
  clinicalPolicy.readings.pulse = { unit: "test-unit", minimum: 1, maximum: 10 };
  getHousehold.mockResolvedValue({ people: [{ id: "person-1", full_name: "Synthetic member",
    date_of_birth: "1990-01-01", is_pregnant: null, status: "active" }] });
  post.mockResolvedValueOnce({ data: { id: "visit-1" }, response: new Response(null, { status: 201 }) })
    .mockResolvedValueOnce({ error: { detail: [{ loc: ["body", 0, "observations", 0, "pulse", "value"],
      msg: "Value is above the configured range" }] }, response: new Response(null, { status: 422 }) })
    .mockResolvedValueOnce({ data: [], response: new Response(null, { status: 201 }) });
  render(<VisitWizard householdId="house-1" />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Synthetic member" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.change(screen.getByLabelText("Pulse · test-unit"), { target: { value: "9" } });
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  fireEvent.click(screen.getByRole("button", { name: "Save visit" }));
  expect(await screen.findByText("Enter a value within the approved range.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Pulse · test-unit"), { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Review visit" }));
  fireEvent.click(screen.getByRole("button", { name: "Save visit" }));
  await screen.findByRole("heading", { name: "Visit saved" });
  expect(post).toHaveBeenCalledTimes(3);
  expect(post.mock.calls[2][1].params.path.visit_id).toBe("visit-1");
});

