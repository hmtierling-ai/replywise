import { describe, expect, it } from "vitest";
import { assertLocalDatabase, parseCleanupArgs } from "./cleanup-e2e";

describe("parseCleanupArgs", () => {
  it("is a dry run unless --apply is given", () => {
    expect(parseCleanupArgs([])).toEqual({ apply: false });
    expect(parseCleanupArgs(["--apply"])).toEqual({ apply: true });
  });

  it("ignores the `--` separator pnpm may forward", () => {
    expect(parseCleanupArgs(["--", "--apply"])).toEqual({ apply: true });
    expect(parseCleanupArgs(["--"])).toEqual({ apply: false });
  });

  it("rejects anything else, so a typo never silently changes the mode", () => {
    expect(() => parseCleanupArgs(["--aply"])).toThrow("unknown argument");
    expect(() => parseCleanupArgs(["--apply=false"])).toThrow("unknown argument");
    expect(() => parseCleanupArgs(["apply"])).toThrow("unknown argument");
  });
});

describe("assertLocalDatabase", () => {
  it.each([
    "postgres://u:p@localhost:5432/replywise",
    "postgres://u:p@127.0.0.1:5432/replywise_test",
    "postgres://u:p@[::1]:5432/replywise",
  ])("allows %s", (url) => {
    expect(() => assertLocalDatabase(url)).not.toThrow();
  });

  it.each([
    "postgres://u:p@postgres.railway.internal:5432/railway",
    "postgres://u:p@db.example.com:5432/replywise_test",
    "postgres://u:p@localhost.evil.com:5432/replywise",
    "postgres://u:p@localhost:5432/replywise?host=db.example.com",
  ])("refuses %s", (url) => {
    expect(() => assertLocalDatabase(url)).toThrow("refusing a non-local database host");
  });
});
