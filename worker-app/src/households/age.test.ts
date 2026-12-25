import { expect, test } from "vitest";
import { ageInYears } from "./age";

test("computes whole years from a date of birth", () => {
  const today = new Date(2026, 5, 15);
  expect(ageInYears("2000-06-15", today)).toBe(26);
  expect(ageInYears("2000-06-16", today)).toBe(25);
});
