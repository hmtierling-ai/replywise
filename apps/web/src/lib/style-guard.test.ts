import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Keeps screens on the design system (spec M10 §4.2): no Tailwind palette colors, arbitrary
 * colors, raw font sizes or dark: color variants outside components/ui and components/patterns.
 */
const SRC = path.resolve(import.meta.dirname, "..");

const RULES: { pattern: RegExp; fix: string }[] = [
  {
    pattern:
      /\b(?:bg|text|border|ring|fill|stroke|outline|decoration|divide)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/g,
    fix: "use a role color (bg-highlight, text-danger, text-accent-foreground, …)",
  },
  { pattern: /-\[(?:#|rgb|oklch|hsl)[^\]]*\]/g, fix: "use a role color, not an arbitrary color" },
  {
    pattern: /\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g,
    fix: "use a text style: text-display, text-title, text-heading, text-body, text-meta or text-label",
  },
  {
    pattern: /\bdark:(?:bg|text|border|ring|fill|stroke|divide)-/g,
    fix: "roles already switch in dark mode; drop the dark: color variant",
  },
];

/** Files allowed to break the rules, each with a reason. */
const ALLOWED: Record<string, string> = {};

function screens(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .filter((f) => !f.startsWith("components/ui/") && !f.startsWith("components/patterns/"));
}

function violations(file: string): string[] {
  const text = readFileSync(path.join(SRC, file), "utf8");
  return RULES.flatMap(({ pattern, fix }) =>
    [...text.matchAll(pattern)].map((m) => `${m[0]} → ${fix}`),
  );
}

describe("style guard", () => {
  it("screens use only roles, text styles and components", () => {
    const found = screens()
      .filter((f) => !(f in ALLOWED))
      .flatMap((f) => violations(f).map((v) => `${f}: ${v}`));
    expect(found).toEqual([]);
  });

  it("patterns follow the same rules", () => {
    const dir = path.join(SRC, "components/patterns");
    const files = (readdirSync(dir, { recursive: true }) as string[])
      .map((f) => `components/patterns/${f.split(path.sep).join("/")}`)
      .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));
    expect(files.flatMap((f) => violations(f).map((v) => `${f}: ${v}`))).toEqual([]);
  });

  it("ui primitives use text styles and the overlay shadow token", () => {
    const dir = path.join(SRC, "components/ui");
    const bad = [
      { pattern: /\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g, fix: "use a text style" },
      { pattern: /\bshadow-(?:sm|md|lg|xl|2xl)\b/g, fix: "use shadow-overlay" },
    ];
    const found = (readdirSync(dir, { recursive: true }) as string[])
      .map((f) => f.split(path.sep).join("/"))
      .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
      .flatMap((f) => {
        const text = readFileSync(path.join(dir, f), "utf8");
        return bad.flatMap(({ pattern, fix }) =>
          [...text.matchAll(pattern)].map((m) => `components/ui/${f}: ${m[0]} → ${fix}`),
        );
      });
    expect(found).toEqual([]);
  });
});
