export type LoginErrorCode =
  | "invalid"
  | "mfa_required"
  | "mfa_invalid"
  | "mfa_enrollment_required"
  | "locked"
  | "rate_limited"
  | "not_hospital_staff"
  | "network"
  | "unknown";

export class LoginError extends Error {
  constructor(public readonly code: LoginErrorCode) {
    super(code);
    this.name = "LoginError";
  }
}
