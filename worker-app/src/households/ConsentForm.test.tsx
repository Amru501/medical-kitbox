import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import ConsentForm, { validateConsentForm } from "./ConsentForm";
import type { PersonRead } from "./householdApi";

afterEach(cleanup);

const person: PersonRead = {
  id: "00000000-0000-4000-8000-000000000021",
  household_id: "00000000-0000-4000-8000-000000000020",
  full_name: "Synthetic Adult",
  date_of_birth: "1980-01-01",
  sex: "unspecified",
  relationship_to_head: "head",
  blood_group: "unknown",
  phone: null,
  email: null,
  email_verified_at: null,
  is_pregnant: null,
  status: "active",
  status_date: null,
  visible_to_head: true,
  notes_for_doctor: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

test("validateConsentForm requires a choice", () => {
  expect(validateConsentForm(null).consent).toBe("required");
  expect(validateConsentForm(true)).toEqual({});
});

test("does not submit until consent is chosen", () => {
  const onSubmit = vi.fn();
  render(
    <ConsentForm people={[person]} initialConsentGiven={false} saving={false} onSubmit={onSubmit} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save consent" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("This field is required.");
});

test("submits consent and visibility", () => {
  const onSubmit = vi.fn();
  render(
    <ConsentForm people={[person]} initialConsentGiven={false} saving={false} onSubmit={onSubmit} />,
  );
  fireEvent.click(screen.getByLabelText("Yes, record consent"));
  const visibility = screen.getByRole("checkbox");
  fireEvent.click(visibility);
  fireEvent.click(screen.getByRole("button", { name: "Save consent" }));
  expect(onSubmit).toHaveBeenCalledWith({
    consent_given: true,
    adult_visibility: [{ person_id: person.id, visible_to_head: false }],
  });
});
