export function ageInYears(isoDate: string, today = new Date()): number {
  const parts = isoDate.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) {
    return 0;
  }
  let age = today.getFullYear() - year;
  const monthIndex = month - 1;
  if (today.getMonth() < monthIndex || (today.getMonth() === monthIndex && today.getDate() < day)) {
    age -= 1;
  }
  return Math.max(age, 0);
}
