import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../i18n";
import HouseholdForm, { validateHouseholdForm } from "./HouseholdForm";

afterEach(cleanup);

test("validateHouseholdForm requires the three household fields", () => {
  expect(validateHouseholdForm({ house_name: "", building_number: "1", village_or_ward: "A" }).house_name).toBe(
    "required",
  );
  expect(
    validateHouseholdForm({ house_name: "House", building_number: "1", village_or_ward: "Ward" }),
  ).toEqual({});
});

test("does not submit when fields are empty and shows alerts", () => {
  const onSubmit = vi.fn();
  render(<HouseholdForm saving={false} onSubmit={onSubmit} />);
  fireEvent.click(screen.getByRole("button", { name: "Save household" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
});

test("submits trimmed household fields", () => {
  const onSubmit = vi.fn();
  render(<HouseholdForm saving={false} onSubmit={onSubmit} />);
  fireEvent.change(screen.getByLabelText("House name"), { target: { value: "  Synthetic House  " } });
  fireEvent.change(screen.getByLabelText("Building number"), { target: { value: "S-101" } });
  fireEvent.change(screen.getByLabelText("Village or ward"), { target: { value: "North Ward" } });
  fireEvent.click(screen.getByRole("button", { name: "Save household" }));
  expect(onSubmit).toHaveBeenCalledWith({
    house_name: "Synthetic House",
    building_number: "S-101",
    village_or_ward: "North Ward",
  });
});
