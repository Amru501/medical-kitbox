export type LoginErrorCode = "invalid" | "locked" | "network" | "not_worker" | "unknown";

export class LoginError extends Error {
  readonly code: LoginErrorCode;

  constructor(code: LoginErrorCode) {
    super(code);
    this.name = "LoginError";
    this.code = code;
  }
}
