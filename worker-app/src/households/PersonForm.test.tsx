import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import PersonForm, { validatePersonForm } from "./PersonForm";

afterEach(cleanup);

const valid = {
  full_name: "Synthetic Member",
  date_of_birth: "1980-01-01",
  sex: "unspecified",
  relationship_to_head: "head",
  blood_group: "unknown",
  notes_for_doctor: "",
  medicines: [],
};

test("validatePersonForm requires identity fields and rejects a future date of birth", () => {
  expect(validatePersonForm({ ...valid, full_name: "" }).full_name).toBe("required");
  expect(validatePersonForm({ ...valid, date_of_birth: "2099-01-01" }, new Date("2026-01-01")).date_of_birth).toBe(
    "futureDate",
  );
  expect(
    validatePersonForm({
      ...valid,
      medicines: [{ name: "A", dose_as_told: "", start_date: "2020-01-01" }],
    }).medicines,
  ).toBe("medicineIncomplete");
  expect(validatePersonForm(valid)).toEqual({});
});

test("does not submit an incomplete member form", () => {
  const onSubmit = vi.fn();
  render(<PersonForm saving={false} onSubmit={onSubmit} />);
  fireEvent.click(screen.getByRole("button", { name: "Save member" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
});

test("submits a complete member form", () => {
  const onSubmit = vi.fn();
  render(<PersonForm saving={false} onSubmit={onSubmit} />);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Synthetic Member" } });
  fireEvent.change(screen.getByLabelText("Date of birth"), { target: { value: "1980-01-01" } });
  fireEvent.change(screen.getByLabelText("Sex"), { target: { value: "unspecified" } });
  fireEvent.change(screen.getByLabelText("Relationship to household head"), { target: { value: "head" } });
  fireEvent.change(screen.getByLabelText("Blood group"), { target: { value: "unknown" } });
  fireEvent.click(screen.getByRole("button", { name: "Save member" }));
  expect(onSubmit).toHaveBeenCalledWith({
    full_name: "Synthetic Member",
    date_of_birth: "1980-01-01",
    sex: "unspecified",
    relationship_to_head: "head",
    blood_group: "unknown",
    notes_for_doctor: "",
    medicines: [],
  });
});
