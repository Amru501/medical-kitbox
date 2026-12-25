import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import HeadEmailSection, { validateHeadEmail, validateVerificationCode } from "./HeadEmailSection";
import type { HouseholdDetail, PersonRead } from "./householdApi";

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
  email: "head@example.test",
  email_verified_at: null,
  is_pregnant: null,
  status: "active",
  status_date: null,
  visible_to_head: true,
  notes_for_doctor: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const household: HouseholdDetail = {
  id: person.household_id,
  house_name: "Synthetic House",
  building_number: "S-101",
  village_or_ward: "North Ward",
  primary_facility_id: "00000000-0000-4000-8000-000000000002",
  consent_recorded_at: null,
  head_person_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  people: [person],
};

test("validateHeadEmail and validateVerificationCode", () => {
  expect(validateHeadEmail("")).toBe("required");
  expect(validateHeadEmail("not-an-email")).toBe("emailInvalid");
  expect(validateHeadEmail("head@example.test")).toBe(null);
  expect(validateVerificationCode("12")).toBe("codeInvalid");
  expect(validateVerificationCode("123456")).toBe(null);
});

test("rejects a short verification code before calling the server", () => {
  const onVerify = vi.fn();
  render(
    <HeadEmailSection
      household={household}
      people={[person]}
      busy={false}
      error={null}
      onSaveEmail={vi.fn()}
      onRequestCode={vi.fn()}
      onVerify={onVerify}
      onSetHead={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("6-digit code"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Check code" }));
  expect(onVerify).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Enter the 6-digit code.");
});
