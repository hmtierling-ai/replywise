import { describe, expect, it } from "vitest";
import { parseCleanupArgs } from "./cleanup-e2e";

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
