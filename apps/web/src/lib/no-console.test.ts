// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");

/** Any console method, by dot or bracket access (console.trace, console["error"], …). */
const CONSOLE_CALL = /\bconsole\s*(\.\s*\w+|\[\s*["'`]\w+["'`]\s*\])\s*\(/;

describe("web logging (spec M7a §4)", () => {
  it("matches every console call form it must refuse", () => {
    for (const call of [
      'console.log("x")',
      "console.error(e)",
      "console.trace()",
      "console.table(rows)",
      'console["error"](e)',
      "console['warn'](e)",
    ]) {
      expect(CONSOLE_CALL.test(call), call).toBe(true);
    }
    expect(CONSOLE_CALL.test("const consoleLike = 1;")).toBe(false);
  });

  // Scans all of apps/web/src, server AND client code. Server code logs through getLogger();
  // client code currently has no logging path at all, so it must not log either.
  it("never calls console anywhere in apps/web/src, server or client code", () => {
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((file) =>
      CONSOLE_CALL.test(readFileSync(join(SRC, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
