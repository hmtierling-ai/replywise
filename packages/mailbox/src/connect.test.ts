import { describe, expect, it } from "vitest";
import { isMailboxUniqueViolation } from "./connect";

// postgres.js puts code and constraint_name on its PostgresError; Drizzle wraps it as `cause`.
const pgError = (code: string, constraintName?: string) =>
  Object.assign(new Error("duplicate key"), { code, constraint_name: constraintName });

describe("isMailboxUniqueViolation", () => {
  it("matches a 23505 on the mailbox unique index, bare or wrapped", () => {
    const raw = pgError("23505", "mail_accounts_user_provider_email_uq");
    expect(isMailboxUniqueViolation(raw)).toBe(true);
    expect(isMailboxUniqueViolation(new Error("query failed", { cause: raw }))).toBe(true);
  });

  it("refuses any other unique violation, so it takes the revoking failure path", () => {
    const other = pgError("23505", "audit_logs_pkey");
    expect(isMailboxUniqueViolation(other)).toBe(false);
    expect(isMailboxUniqueViolation(new Error("query failed", { cause: other }))).toBe(false);
    expect(isMailboxUniqueViolation(pgError("23505"))).toBe(false);
  });

  it("refuses other errors carrying the constraint name", () => {
    expect(isMailboxUniqueViolation(pgError("23503", "mail_accounts_user_provider_email_uq"))).toBe(
      false,
    );
    expect(isMailboxUniqueViolation(null)).toBe(false);
    expect(isMailboxUniqueViolation("23505")).toBe(false);
  });
});
