import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/contrast";
import { CONTRAST_PAIRS, PRIMITIVES, ROLES, TEXT_STYLES } from "@/lib/design-tokens";

const css = readFileSync(path.resolve(import.meta.dirname, "globals.css"), "utf8");

function block(selector: RegExp): string {
  const match = css.match(selector);
  if (!match?.[1]) throw new Error(`block ${selector} not found in globals.css`);
  return match[1];
}

const primitives = new Map(
  [
    ...block(/\/\* primitives \*\/\s*:root\s*\{([^}]*)\}/).matchAll(
      /--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g,
    ),
  ].map((m) => [m[1] as string, m[2] as string]),
);

function roles(selector: RegExp): Map<string, string> {
  return new Map(
    [...block(selector).matchAll(/--([a-z-]+):\s*var\(--([a-z0-9-]+)\)/g)].map((m) => [
      m[1] as string,
      primitives.get(m[2] as string) ?? `unresolved:${m[2]}`,
    ]),
  );
}

const THEMES = {
  light: roles(/\/\* roles: light \*\/\s*:root,\s*\.light\s*\{([^}]*)\}/),
  dark: roles(/\/\* roles: dark \*\/\s*\.dark\s*\{([^}]*)\}/),
};

describe("design tokens", () => {
  it("defines every primitive as a hex color", () => {
    for (const name of PRIMITIVES) expect(primitives.get(name), name).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it("has no primitive missing from PRIMITIVES or left undeclared", () => {
    expect([...primitives.keys()].sort()).toEqual([...PRIMITIVES].sort());
  });

  it("has no text style missing from TEXT_STYLES or left undeclared", () => {
    const names = [...css.matchAll(/@utility text-(\w+)\s*\{/g)].map((m) => m[1]);
    expect(names.sort()).toEqual([...TEXT_STYLES].sort());
  });

  it("defines every ROLES entry in the light block", () => {
    expect([...THEMES.light.keys()]).toEqual(expect.arrayContaining([...ROLES]));
  });

  for (const [theme, map] of Object.entries(THEMES)) {
    it(`maps every role to a primitive in ${theme}`, () => {
      for (const role of ROLES) expect(map.get(role), `${theme} ${role}`).toMatch(/^#/);
    });

    it(`meets WCAG AA in ${theme}`, () => {
      for (const { fg, bg, min } of CONTRAST_PAIRS) {
        const ratio = contrastRatio(map.get(fg) as string, map.get(bg) as string);
        expect(
          ratio,
          `${theme}: ${fg} on ${bg} = ${ratio.toFixed(2)}, needs ${min}`,
        ).toBeGreaterThanOrEqual(min);
      }
    });
  }
});
