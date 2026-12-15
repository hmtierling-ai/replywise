# M10 Design System ("paper & ink") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Replywise a paper/ink/orange identity where every visual decision lives in exactly one place (tokens → text styles → components → patterns), documented on a live `/design-system` page and in `apps/web/DESIGN.md`, and protected by guard tests.

**Architecture:** CSS variables in `globals.css` in three layers (primitives → semantic roles → Tailwind `@utility` text styles); shadcn base components restyled with `cva` variants; a new `components/patterns` folder for repeated app structures; every screen migrated to roles/text styles/components; a Vitest style guard and a WCAG contrast test keep it that way.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS 4 (`@theme inline`, `@utility`), shadcn (radix-nova) components, `class-variance-authority`, `cn` 0.5 (shadcn's tailwind-merge replacement, configured via `cn/config`), Vitest + Testing Library (jsdom), Playwright, Biome.

**Spec:** `docs/superpowers/specs/2026-12-15-m10-design-system-design.md`

## Global Constraints

- All work in `apps/web`. Commit identity: `hmtierling@gmail.com` (already the worktree's git config). End commit messages with the attribution trailer given by the session.
- Behavior, routes, copy, heading levels, ARIA roles and accessible names do not change. Uppercase is CSS `text-transform` only — never change the text in the DOM.
- UI text stays English.
- Screens (everything outside `components/ui` and `components/patterns`) use only: semantic role colors (`background`, `surface`, `foreground`, `muted-foreground`, `border`, `hover`, `primary`, `primary-foreground`, `accent`, `accent-foreground`, `danger`, `highlight`, `focus-ring`, plus the re-pointed shadcn names `muted`, `destructive`, `card`, `popover`, `secondary`, `input`, `ring`, `sidebar-*`), the six text styles, and components. `className` on components is for placement only (margin, grid, width, position).
- Text styles (`text-display`, `text-title`, `text-heading`, `text-body`, `text-meta`, `text-label`) set typography only (family, size, line height, weight, tracking, case) — never color. Helper text is `text-meta text-muted-foreground`.
- Never use Tailwind palette colors (`bg-amber-200`), arbitrary colors (`bg-[#fff]`), raw font sizes (`text-sm`) or `dark:` color variants in screens or patterns.
- `cn` must come from `@/lib/utils` everywhere (including `components/ui`) — it is configured to know the text styles.
- Biome ignores `components/ui` (shadcn formatting there is kept as is); everything else must pass `pnpm lint`.
- Commands (run from the worktree root unless noted): focused unit test `pnpm --filter @replywise/web exec vitest run <path>`; full web suite `pnpm --filter @replywise/web test`; typecheck `pnpm --filter @replywise/web typecheck`; lint `pnpm lint`; build `pnpm --filter @replywise/web build`. e2e needs a `.env` and does not run locally — never read `.env`.

### Plan-level rulings (deviations from the spec, with reasons)

1. **Text styles carry no color** (spec §1.3 gave `text-meta` the muted color). A color inside a text style fights the role classes (`text-meta text-danger`) through CSS order, and `cn` would drop one of them. Helper text is therefore `text-meta text-muted-foreground`.
2. **Palette tuned for WCAG AA** (allowed by spec §1.1): orange split into `orange-400 #F26B1D` (dark-mode accent and accent text), `orange-500 #E35D0B` (light accent/ring, 3.11:1 on paper) and `orange-700 #A8430A` (light accent text, 5.22:1); `ink-400 #A39E93`; new `ink-750 #333230` (dark hover); `red-600 #B3322A`; `red-400 #EC7469`. Dark `hover` is `ink-750` (spec said ink-700) so menu hover is visible on the dark surface.
3. **shadcn `accent` meant "hover surface"** (dropdown menu items). Task 1 changes `components/ui/dropdown-menu.tsx` to `bg-hover`/`text-foreground` so `--accent` can be the orange role.
4. **Category chips:** urgent → `accent`, important and needs_reply → `neutral`, informational and low_priority → `outline`. Status chips: success-like → `neutral`, error-like → `danger`, unverified → `outline`. `Chip` therefore has four variants: `neutral`, `accent`, `outline`, `danger`.
5. **Open row in dark mode:** the unread dot inside an open (inverted) row uses `bg-primary-foreground`, because orange on paper is under 3:1.

### Migration mapping (used by Tasks 6–10)

| Today | Becomes |
|---|---|
| page `<h1 className="text-xl font-semibold tracking-tight">` | `PageHeader` (keeps the h1) |
| `text-sm font-medium` / `text-sm font-semibold` headings (h2/h3, labels of sections) | `text-heading` |
| `text-base font-semibold` empty-state titles | `EmptyState` |
| `text-sm` running text, row sender/subject | `text-body` |
| `text-sm text-muted-foreground` sentences | `text-meta text-muted-foreground` |
| `text-xs text-muted-foreground` sentences (e.g. "Why" line) | `text-meta text-muted-foreground` |
| `text-xs` short metadata (time, count, status word) | `text-label` (+ `text-muted-foreground` when it was muted) |
| `text-sm text-destructive` form/action error with `role="alert"` | `FieldError` |
| `text-sm text-destructive` that is not an error message | `text-body text-danger` |
| `text-base` / `text-xl` elsewhere | `text-heading` / `text-title` |
| `bg-amber-200 dark:bg-amber-500/40` | `bg-highlight` |
| `text-amber-700 dark:text-amber-400` | `text-accent-foreground` |
| banner/alert boxes (`ai-status-banner`, `ai-limit-alert`, `MailboxFlash`) | `Notice` |
| Settings `<section className="... border-t border-border pt-6 ...">` + h2 + description | `SectionHeader` inside the section |
| label + input + help + error blocks | `FormField` |
| `Badge` | `Chip` |
| `Card*` | `Panel*` |

---

## File structure

| File | Responsibility |
|---|---|
| `src/app/globals.css` (rewrite) | primitives, role mapping (light/dark + `.light`/`.dark` wrappers), `@theme inline` registration, text-style `@utility`s, base layer |
| `src/lib/design-tokens.ts` (new) | names only: `TEXT_STYLES`, `PRIMITIVES`, `ROLES`, `CONTRAST_PAIRS` — shared by `cn` config, tests and the design-system page |
| `src/lib/utils.ts` (rewrite) | `cn` created with `createCn` so text styles merge as font sizes |
| `src/lib/contrast.ts` (new) | `contrastRatio(hexA, hexB)` |
| `src/app/globals.contrast.test.ts` (new) | parses globals.css; asserts every `CONTRAST_PAIRS` entry in light and dark |
| `src/lib/style-guard.test.ts` (new) | fails on forbidden classes outside `components/ui` / `components/patterns`; temporary `PENDING` list shrinks per task |
| `src/components/ui/button.tsx`, `chip.tsx` (renamed from badge), `input.tsx`, `textarea.tsx` (new), `panel.tsx` (replaces card), `dropdown-menu.tsx` | base components |
| `src/components/patterns/*.tsx` (new) | `eyebrow`, `field-error`, `form-field`, `section-header`, `notice`, `page-header`, `empty-state`, `list-row` |
| `src/app/(app)/design-system/page.tsx` + `src/components/design-system/*.tsx` (new) | the live spec page |
| `apps/web/DESIGN.md` (new) | rules, usage, change recipes |
| `e2e/design-system.spec.ts` (new) | smoke test |

---

### Task 1: Tokens, configured `cn`, contrast test

**Files:**
- Rewrite: `apps/web/src/app/globals.css`
- Create: `apps/web/src/lib/design-tokens.ts`, `apps/web/src/lib/contrast.ts`, `apps/web/src/lib/contrast.test.ts`, `apps/web/src/app/globals.contrast.test.ts`, `apps/web/src/lib/utils.test.ts`
- Rewrite: `apps/web/src/lib/utils.ts`
- Modify: every file in `apps/web/src/components/ui/*.tsx` that has `import { cn } from "cn"` → `import { cn } from "@/lib/utils"`; `apps/web/src/components/ui/dropdown-menu.tsx` (accent → hover)

**Interfaces:**
- Produces: `TEXT_STYLES` (`readonly ["display","title","heading","body","meta","label"]`), `PRIMITIVES` (readonly string[] of primitive names without `--`), `ROLES` (readonly string[] of role names), `CONTRAST_PAIRS` (`readonly { fg: string; bg: string; min: 3 | 4.5 }[]`), `contrastRatio(a: string, b: string): number`, `cn(...inputs)` from `@/lib/utils`. CSS classes: `bg-surface`, `bg-hover`, `text-danger`, `bg-danger`, `border-danger`, `bg-highlight`, `ring-focus-ring`, `text-accent-foreground`, `bg-accent`, and the six `text-<style>` utilities.

- [ ] **Step 1: Write `design-tokens.ts`**

```ts
/** Names of the design tokens (spec M10 §1). Values live only in src/app/globals.css. */

export const TEXT_STYLES = ["display", "title", "heading", "body", "meta", "label"] as const;
export type TextStyle = (typeof TEXT_STYLES)[number];

export const PRIMITIVES = [
  "paper-50",
  "paper-100",
  "paper-200",
  "paper-300",
  "ink-900",
  "ink-800",
  "ink-750",
  "ink-700",
  "ink-600",
  "ink-400",
  "orange-400",
  "orange-500",
  "orange-700",
  "red-600",
  "red-400",
  "amber-200",
  "amber-700",
] as const;

export const ROLES = [
  "background",
  "surface",
  "foreground",
  "muted-foreground",
  "border",
  "hover",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
  "danger",
  "highlight",
  "focus-ring",
] as const;
export type Role = (typeof ROLES)[number];

/** WCAG AA pairs checked in light and dark (spec M10 §4.2): 4.5 for text, 3 for graphics. */
export const CONTRAST_PAIRS: readonly { fg: Role; bg: Role; min: 3 | 4.5 }[] = [
  ...(["foreground", "muted-foreground", "accent-foreground", "danger"] as const).flatMap((fg) =>
    (["background", "surface"] as const).map((bg) => ({ fg, bg, min: 4.5 as const })),
  ),
  { fg: "foreground", bg: "hover", min: 4.5 },
  { fg: "muted-foreground", bg: "hover", min: 4.5 },
  { fg: "primary-foreground", bg: "primary", min: 4.5 },
  { fg: "primary-foreground", bg: "danger", min: 4.5 },
  { fg: "foreground", bg: "highlight", min: 4.5 },
  { fg: "accent", bg: "background", min: 3 },
  { fg: "accent", bg: "surface", min: 3 },
  { fg: "focus-ring", bg: "background", min: 3 },
  { fg: "focus-ring", bg: "surface", min: 3 },
];
```

- [ ] **Step 2: Write the failing contrast-helper test** `src/lib/contrast.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

describe("contrastRatio", () => {
  it("is 21 for black on white and symmetric", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 1);
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 1);
  });
  it("is 1 for identical colors", () => {
    expect(contrastRatio("#F1EEE7", "#f1eee7")).toBeCloseTo(1, 5);
  });
  it("matches a known pair", () => {
    expect(contrastRatio("#232323", "#F1EEE7")).toBeCloseTo(13.56, 1);
  });
});
```

Run: `pnpm --filter @replywise/web exec vitest run src/lib/contrast.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/contrast.ts`**

```ts
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two `#RRGGBB` colors. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
```

Run the test again — Expected: PASS.

- [ ] **Step 4: Write the failing tokens test** `src/app/globals.contrast.test.ts`

```ts
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/contrast";
import { CONTRAST_PAIRS, PRIMITIVES, ROLES } from "@/lib/design-tokens";

const css = readFileSync(path.resolve(import.meta.dirname, "globals.css"), "utf8");

function block(selector: RegExp): string {
  const match = css.match(selector);
  if (!match?.[1]) throw new Error(`block ${selector} not found in globals.css`);
  return match[1];
}

const primitives = new Map(
  [...block(/\/\* primitives \*\/\s*:root\s*\{([^}]*)\}/).matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)].map(
    (m) => [m[1] as string, m[2] as string],
  ),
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

  for (const [theme, map] of Object.entries(THEMES)) {
    it(`maps every role to a primitive in ${theme}`, () => {
      for (const role of ROLES) expect(map.get(role), `${theme} ${role}`).toMatch(/^#/);
    });

    it(`meets WCAG AA in ${theme}`, () => {
      for (const { fg, bg, min } of CONTRAST_PAIRS) {
        const ratio = contrastRatio(map.get(fg) as string, map.get(bg) as string);
        expect(ratio, `${theme}: ${fg} on ${bg} = ${ratio.toFixed(2)}, needs ${min}`).toBeGreaterThanOrEqual(min);
      }
    });
  }
});
```

Run: `pnpm --filter @replywise/web exec vitest run src/app/globals.contrast.test.ts` — Expected: FAIL ("block ... not found").

- [ ] **Step 5: Rewrite `src/app/globals.css`**

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "shadcn/tailwind.css";

@custom-variant dark (&:is(.dark *));

/*
 * Design tokens (spec M10 §1). Three layers:
 *   1. primitives — the only literal colors in the app;
 *   2. roles — what screens use; light/dark only re-map roles to primitives;
 *   3. text styles — the six @utility classes at the end of this file.
 * Change recipes: apps/web/DESIGN.md.
 */

/* primitives */
:root {
  --paper-50: #f8f6f1;
  --paper-100: #f1eee7;
  --paper-200: #e5e1d8;
  --paper-300: #d3cec3;
  --ink-900: #232323;
  --ink-800: #2c2c2b;
  --ink-750: #333230;
  --ink-700: #3a3936;
  --ink-600: #5e5a53;
  --ink-400: #a39e93;
  --orange-400: #f26b1d;
  --orange-500: #e35d0b;
  --orange-700: #a8430a;
  --red-600: #b3322a;
  --red-400: #ec7469;
  --amber-200: #f5d98b;
  --amber-700: #7a5a0e;
  --radius: 0.375rem;
  --shadow-overlay: 0 8px 24px rgb(35 35 35 / 0.12);
}

/* roles: light */
:root,
.light {
  --background: var(--paper-100);
  --surface: var(--paper-50);
  --foreground: var(--ink-900);
  --muted-foreground: var(--ink-600);
  --border: var(--paper-300);
  --hover: var(--paper-200);
  --primary: var(--ink-900);
  --primary-foreground: var(--paper-100);
  --accent: var(--orange-500);
  --accent-foreground: var(--orange-700);
  --danger: var(--red-600);
  --highlight: var(--amber-200);
  --focus-ring: var(--orange-500);
}

/* roles: dark */
.dark {
  --background: var(--ink-900);
  --surface: var(--ink-800);
  --foreground: var(--paper-100);
  --muted-foreground: var(--ink-400);
  --border: var(--ink-700);
  --hover: var(--ink-750);
  --primary: var(--paper-100);
  --primary-foreground: var(--ink-900);
  --accent: var(--orange-400);
  --accent-foreground: var(--orange-400);
  --danger: var(--red-400);
  --highlight: var(--amber-700);
  --focus-ring: var(--orange-400);
}

/* shadcn names, re-pointed at the roles (same in both themes) */
:root,
.light,
.dark {
  color: var(--foreground);
  --card: var(--surface);
  --card-foreground: var(--foreground);
  --popover: var(--surface);
  --popover-foreground: var(--foreground);
  --secondary: var(--hover);
  --secondary-foreground: var(--foreground);
  --muted: var(--hover);
  --destructive: var(--danger);
  --input: var(--border);
  --ring: var(--focus-ring);
  --chart-1: var(--foreground);
  --chart-2: var(--muted-foreground);
  --chart-3: var(--accent);
  --chart-4: var(--border);
  --chart-5: var(--danger);
  --sidebar: var(--background);
  --sidebar-foreground: var(--foreground);
  --sidebar-primary: var(--primary);
  --sidebar-primary-foreground: var(--primary-foreground);
  --sidebar-accent: var(--hover);
  --sidebar-accent-foreground: var(--foreground);
  --sidebar-border: var(--border);
  --sidebar-ring: var(--focus-ring);
}

@theme inline {
  --color-background: var(--background);
  --color-surface: var(--surface);
  --color-foreground: var(--foreground);
  --color-muted-foreground: var(--muted-foreground);
  --color-border: var(--border);
  --color-hover: var(--hover);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-danger: var(--danger);
  --color-highlight: var(--highlight);
  --color-focus-ring: var(--focus-ring);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-destructive: var(--destructive);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
  --font-sans: var(--font-sans);
  --font-mono: var(--font-geist-mono);
  --font-heading: var(--font-sans);
  --shadow-overlay: var(--shadow-overlay);
  --radius-sm: calc(var(--radius) * 0.6);
  --radius-md: calc(var(--radius) * 0.8);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) * 1.4);
  --radius-2xl: calc(var(--radius) * 1.8);
  --radius-3xl: calc(var(--radius) * 2.2);
  --radius-4xl: calc(var(--radius) * 2.6);
}

/* text styles (typography only — never color; spec M10 §1.3, plan ruling 1) */
@utility text-display {
  font-family: var(--font-sans);
  font-size: 2.5rem;
  line-height: 2.75rem;
  font-weight: 500;
  letter-spacing: -0.01em;
}
@utility text-title {
  font-family: var(--font-sans);
  font-size: 1.375rem;
  line-height: 1.75rem;
  font-weight: 500;
  letter-spacing: -0.005em;
}
@utility text-heading {
  font-family: var(--font-sans);
  font-size: 0.9375rem;
  line-height: 1.375rem;
  font-weight: 500;
}
@utility text-body {
  font-family: var(--font-sans);
  font-size: 0.875rem;
  line-height: 1.375rem;
  font-weight: 400;
}
@utility text-meta {
  font-family: var(--font-sans);
  font-size: 0.8125rem;
  line-height: 1.125rem;
  font-weight: 400;
}
@utility text-label {
  font-family: var(--font-geist-mono), ui-monospace, monospace;
  font-size: 0.6875rem;
  line-height: 1rem;
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

@layer base {
  * {
    @apply border-border outline-focus-ring/50;
  }
  body {
    @apply bg-background text-body text-foreground;
  }
  html {
    @apply font-sans;
  }
}
```

Run the tokens test again — Expected: PASS. If a pair fails, adjust only the primitive value in `globals.css` until it passes, and report the change.

- [ ] **Step 6: Write the failing `cn` test** `src/lib/utils.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("treats text styles as font sizes, not colors", () => {
    expect(cn("text-meta", "text-muted-foreground")).toBe("text-meta text-muted-foreground");
    expect(cn("text-body text-danger")).toBe("text-body text-danger");
  });
  it("lets a later text style or raw size win", () => {
    expect(cn("text-label", "text-title")).toBe("text-title");
    expect(cn("text-sm", "text-meta")).toBe("text-meta");
  });
  it("still merges ordinary conflicts", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
    expect(cn("bg-hover", "bg-surface")).toBe("bg-surface");
  });
});
```

Run: `pnpm --filter @replywise/web exec vitest run src/lib/utils.test.ts` — Expected: FAIL on the first case.

- [ ] **Step 7: Rewrite `src/lib/utils.ts`**

```ts
import { createCn } from "cn/config";
import { TEXT_STYLES } from "./design-tokens";

/** Class joiner + Tailwind conflict resolver that knows the design system's text styles. */
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: [...TEXT_STYLES] }] } },
});
```

Run the test — Expected: PASS.

- [ ] **Step 8: Point `components/ui` at the configured `cn` and free `accent`**

In every `src/components/ui/*.tsx`, replace `import { cn } from "cn"` with `import { cn } from "@/lib/utils"`. In `src/components/ui/dropdown-menu.tsx` replace every `bg-accent` with `bg-hover` and every `text-accent-foreground` with `text-foreground` (keep the `focus:`/`data-*:` prefixes as they are).

Check: `grep -rn 'from "cn"' apps/web/src` prints only `src/lib/utils.ts`; `grep -n "accent" apps/web/src/components/ui/dropdown-menu.tsx` prints nothing.

- [ ] **Step 9: Verify and commit**

Run full web suite, typecheck, lint. Expected: all pass (the look changes; no behavior changes).

```bash
git add apps/web/src/app/globals.css apps/web/src/app/globals.contrast.test.ts apps/web/src/lib apps/web/src/components/ui
git commit -m "feat(web): paper & ink design tokens, text styles and contrast test"
```

---

### Task 2: Style guard

**Files:**
- Create: `apps/web/src/lib/style-guard.test.ts`

**Interfaces:**
- Produces: the `PENDING` set inside the test. Tasks 6–10 delete their files from it; Task 11 removes the mechanism.

- [ ] **Step 1: Write the guard**

```ts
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

/** Not migrated yet (Tasks 6–10 remove entries; Task 11 deletes this set). */
const PENDING = new Set<string>([
  "app/(app)/search/page.tsx",
  "app/(app)/settings/ai/page.tsx",
  "app/(app)/settings/mailboxes/page.tsx",
  "app/(app)/settings/page.tsx",
  "app/(auth)/layout.tsx",
  "components/app-shell/app-shell.tsx",
  "components/app-shell/nav-links.tsx",
  "components/app-shell/sidebar-content.tsx",
  "components/app-shell/user-menu.tsx",
  "components/auth/auth-gates.tsx",
  "components/auth/sign-in-form.tsx",
  "components/auth/sign-up-form.tsx",
  "components/inbox/ai-status-banner.tsx",
  "components/inbox/empty-inbox.tsx",
  "components/inbox/other-tabs.tsx",
  "components/inbox/pane-back-link.tsx",
  "components/inbox/thread-list.tsx",
  "components/inbox/thread-pane.tsx",
  "components/mailboxes/connect-buttons.tsx",
  "components/mailboxes/flash.tsx",
  "components/mailboxes/mailbox-list.tsx",
  "components/search/gmail-search.tsx",
  "components/settings/ai-settings.tsx",
  "components/settings/writing-settings.tsx",
  "components/thread/ai-limit-alert.tsx",
  "components/thread/generate-form.tsx",
  "components/thread/insight-panel.tsx",
  "components/thread/placeholder-editor.tsx",
  "components/thread/reply-composer.tsx",
  "components/thread/send-controls.tsx",
  "components/thread/send-countdown.tsx",
  "components/thread/summary-panel.tsx",
  "components/thread/thread-view.tsx",
  "components/trash/delete-thread-button.tsx",
  "components/trash/thread-selection.tsx",
  "components/trash/trash-toast.tsx",
]);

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
      .filter((f) => !(f in ALLOWED) && !PENDING.has(f))
      .flatMap((f) => violations(f).map((v) => `${f}: ${v}`));
    expect(found).toEqual([]);
  });

  it("PENDING lists only files that still need migrating", () => {
    const done = [...PENDING].filter((f) => violations(f).length === 0);
    expect(done, "migrated — remove from PENDING").toEqual([]);
  });

  it("patterns follow the same rules", () => {
    const dir = path.join(SRC, "components/patterns");
    const files = (readdirSync(dir, { recursive: true }) as string[])
      .map((f) => `components/patterns/${f.split(path.sep).join("/")}`)
      .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"));
    expect(files.flatMap((f) => violations(f).map((v) => `${f}: ${v}`))).toEqual([]);
  });
});
```

The third test reads `components/patterns`, which Task 5 creates. Until then guard it: wrap its body in `if (!existsSync(dir)) return;` (import `existsSync` from `node:fs`).

- [ ] **Step 2: Run it** — `pnpm --filter @replywise/web exec vitest run src/lib/style-guard.test.ts`. Expected: PASS (every violating file is in `PENDING`). If the first test fails, a file was missed: add it to `PENDING` only if its violations predate this branch, and report it.

- [ ] **Step 3: Prove it bites** — temporarily add `<p className="text-sm" />` to `src/components/local-time.tsx`, run the guard (Expected: FAIL naming `components/local-time.tsx: text-sm → use a text style…`), revert.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/style-guard.test.ts
git commit -m "test(web): style guard keeps screens on design-system roles and text styles"
```

---

### Task 3: Button and Chip

**Files:**
- Rewrite: `apps/web/src/components/ui/button.tsx`
- Create: `apps/web/src/components/ui/chip.tsx`, `apps/web/src/components/ui/button.test.tsx`, `apps/web/src/components/ui/chip.test.tsx`
- Delete: `apps/web/src/components/ui/badge.tsx`
- Modify (variant renames): every `<Button variant=…|size=…>` user; `components/inbox/category-badge.tsx`, `components/inbox/thread-list.tsx`, `components/mailboxes/mailbox-list.tsx`, `components/settings/ai-settings.tsx`

**Interfaces:**
- Produces: `Button` props `variant?: "primary" | "secondary" | "ghost" | "danger"` (default `primary`), `size?: "sm" | "md" | "icon"` (default `md`), `asChild?`; `buttonVariants`. `Chip` props `variant?: "neutral" | "accent" | "outline" | "danger"` (default `neutral`), `asChild?`; `chipVariants`.
- Renames for callers: `variant="outline"` → `secondary`; `variant="destructive"` → `danger`; implicit default stays implicit (`primary`); `size="sm"` stays; `size="icon"` stays; no `size="default"`/`lg`/`xs` usages exist.

- [ ] **Step 1: Failing tests**

`src/components/ui/button.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("defaults to the primary variant and md size", () => {
    render(<Button>Send</Button>);
    const button = screen.getByRole("button", { name: "Send" });
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("data-size", "md");
    expect(button.className).toContain("text-label");
  });
  it("keeps the DOM text (uppercase is CSS only)", () => {
    render(<Button variant="danger">Delete</Button>);
    expect(screen.getByRole("button").textContent).toBe("Delete");
  });
  it("lets className place but not restyle type", () => {
    render(<Button className="w-full">Go</Button>);
    expect(screen.getByRole("button").className).toContain("w-full");
  });
});
```

`src/components/ui/chip.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Chip } from "./chip";

describe("Chip", () => {
  it("renders a span in the neutral variant by default", () => {
    render(<Chip>Important</Chip>);
    const chip = screen.getByText("Important");
    expect(chip.tagName).toBe("SPAN");
    expect(chip).toHaveAttribute("data-variant", "neutral");
    expect(chip.className).toContain("text-label");
  });
  it.each(["accent", "outline", "danger"] as const)("supports %s", (variant) => {
    render(<Chip variant={variant}>x</Chip>);
    expect(screen.getByText("x")).toHaveAttribute("data-variant", variant);
  });
});
```

Run both — Expected: FAIL.

- [ ] **Step 2: `src/components/ui/button.tsx`**

```tsx
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-transparent text-label whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary/85",
        secondary: "border-border bg-hover text-foreground hover:bg-border/60 aria-expanded:bg-border/60",
        ghost: "text-foreground hover:bg-hover aria-expanded:bg-hover",
        danger: "bg-danger text-primary-foreground hover:bg-danger/85",
      },
      size: {
        sm: "h-7 px-2.5 [&_svg:not([class*='size-'])]:size-3.5",
        md: "h-9 px-3.5",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  }
)

function Button({
  className,
  variant = "primary",
  size = "md",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Button, buttonVariants }
```

Note: `danger` uses `text-primary-foreground` on `bg-danger` (paper on red-600 5.32:1 light, ink on red-400 5.44:1 dark); the contrast test checks this pair.

- [ ] **Step 3: `src/components/ui/chip.tsx`** (delete `badge.tsx`)

```tsx
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"
import { cn } from "@/lib/utils"

const chipVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-sm border border-transparent px-1.5 text-label whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        neutral: "bg-hover text-foreground",
        accent: "border-accent/40 text-accent-foreground",
        outline: "border-border text-muted-foreground",
        danger: "border-danger/40 text-danger",
      },
    },
    defaultVariants: { variant: "neutral" },
  }
)

function Chip({
  className,
  variant = "neutral",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof chipVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"
  return (
    <Comp
      data-slot="chip"
      data-variant={variant}
      className={cn(chipVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Chip, chipVariants }
```

- [ ] **Step 4: Update callers**

- `components/inbox/category-badge.tsx`:

```tsx
import { CATEGORY_META, type InboxCategory } from "@replywise/core";
import { Chip } from "@/components/ui/chip";

/** Plan ruling 4: only Urgent draws the accent; the label carries the rest. */
const VARIANT = {
  urgent: "accent",
  important: "neutral",
  needs_reply: "neutral",
  informational: "outline",
  low_priority: "outline",
} as const satisfies Record<InboxCategory, "accent" | "neutral" | "outline">;

export function CategoryBadge({ category }: { category: InboxCategory }) {
  return (
    <Chip variant={VARIANT[category]} data-category={category}>
      {CATEGORY_META[category].label}
    </Chip>
  );
}
```

- `components/inbox/thread-list.tsx`: `import { Badge } from "@/components/ui/badge"` → `import { Chip } from "@/components/ui/chip"`; `<Badge variant="outline">` → `<Chip variant="outline">` (and its closing tag).
- `components/mailboxes/mailbox-list.tsx`: status type `"secondary" | "destructive"` → `"neutral" | "danger"`; `active` → `neutral`, `needs_reauth` and `error` → `danger`; `Badge` → `Chip`.
- `components/settings/ai-settings.tsx`: `valid` → `neutral`, `invalid` → `danger`, `unverified` → `outline`; `Badge` → `Chip`.
- Every `<Button variant="outline"` → `variant="secondary"`; `<Button variant="destructive"` → `variant="danger"`. Find them with `grep -rn 'variant="outline"\|variant="destructive"' apps/web/src --include=*.tsx | grep -v components/ui`. `alert-dialog.tsx` may pass `variant` to `Button` internally — update it to the new names too.

- [ ] **Step 5: Verify** — focused tests for button, chip, category-badge users; full suite; typecheck (catches every stale variant name); lint. Expected: all pass. Existing tests asserting `data-variant="outline"`/`"destructive"` or `Badge` get the new names — the only allowed test edits in this task.

- [ ] **Step 6: Commit**

```bash
git add -A apps/web/src
git commit -m "feat(web): Button and Chip on design-system variants (Badge renamed to Chip)"
```

---

### Task 4: Input, Textarea, Panel

**Files:**
- Rewrite: `apps/web/src/components/ui/input.tsx`
- Create: `apps/web/src/components/ui/textarea.tsx`, `apps/web/src/components/ui/panel.tsx`, `apps/web/src/components/ui/panel.test.tsx`, `apps/web/src/components/ui/textarea.test.tsx`
- Delete: `apps/web/src/components/ui/card.tsx`
- Modify: `components/auth/sign-in-form.tsx`, `components/auth/sign-up-form.tsx`, `components/auth/auth-gates.tsx` (Card → Panel); `components/thread/placeholder-editor.tsx`, `components/thread/generate-form.tsx`, `components/settings/writing-settings.tsx` (raw `<textarea>` → shared box)

**Interfaces:**
- Produces: `Input` (same props as today); `Textarea` (`React.ComponentProps<"textarea">`); `TEXTAREA_BOX` (string: the box and text metrics shared by `Textarea` and the placeholder mirror); `Panel`, `PanelHeader` (`{ eyebrow?: ReactNode; title?: ReactNode; description?: ReactNode; titleAs?: "h1" | "h2" | "h3" | "div"; children? }`), `PanelBody`, `PanelFooter` — all `React.ComponentProps<"div">` plus the listed props.

- [ ] **Step 1: Failing tests**

`src/components/ui/panel.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Panel, PanelBody, PanelFooter, PanelHeader } from "./panel";

describe("Panel", () => {
  it("renders header parts with the chosen heading level", () => {
    render(
      <Panel>
        <PanelHeader eyebrow="Account" title="Sign in" titleAs="h1" description="Welcome back" />
        <PanelBody>body</PanelBody>
        <PanelFooter>footer</PanelFooter>
      </Panel>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Account").className).toContain("text-label");
    expect(screen.getByText("Welcome back").className).toContain("text-meta");
    expect(screen.getByText("body")).toBeInTheDocument();
    expect(screen.getByText("footer")).toBeInTheDocument();
  });
  it("has no shadow and a 1px border", () => {
    render(<Panel data-testid="p" />);
    const panel = screen.getByTestId("p");
    expect(panel.className).toContain("border");
    expect(panel.className).not.toMatch(/shadow|ring-/);
  });
});
```

`src/components/ui/textarea.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TEXTAREA_BOX, Textarea } from "./textarea";

describe("Textarea", () => {
  it("uses the shared box metrics", () => {
    render(<Textarea aria-label="Body" />);
    for (const cls of TEXTAREA_BOX.split(" ")) {
      expect(screen.getByRole("textbox", { name: "Body" }).className).toContain(cls);
    }
  });
});
```

Run — Expected: FAIL.

- [ ] **Step 2: `src/components/ui/input.tsx`**

```tsx
import * as React from "react"
import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-border bg-surface px-3 text-body text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-focus-ring focus-visible:ring-2 focus-visible:ring-focus-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger file:border-0 file:bg-transparent file:text-label",
        className
      )}
      {...props}
    />
  )
}

export { Input }
```

- [ ] **Step 3: `src/components/ui/textarea.tsx`**

```tsx
import * as React from "react"
import { cn } from "@/lib/utils"

/** Box and text metrics shared with the placeholder mirror (it must match to the pixel). */
const TEXTAREA_BOX =
  "rounded-md border px-3 py-2 text-body whitespace-pre-wrap break-words [scrollbar-gutter:stable]"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        TEXTAREA_BOX,
        "block w-full border-border bg-surface text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-focus-ring focus-visible:ring-2 focus-visible:ring-focus-ring/30 disabled:opacity-50 aria-invalid:border-danger",
        className
      )}
      {...props}
    />
  )
}

export { Textarea, TEXTAREA_BOX }
```

- [ ] **Step 4: `src/components/ui/panel.tsx`** (delete `card.tsx`)

```tsx
import * as React from "react"
import { cn } from "@/lib/utils"

function Panel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel"
      className={cn("flex flex-col rounded-lg border border-border bg-surface text-foreground", className)}
      {...props}
    />
  )
}

function PanelHeader({
  eyebrow,
  title,
  description,
  titleAs: Title = "div",
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  eyebrow?: React.ReactNode
  title?: React.ReactNode
  description?: React.ReactNode
  titleAs?: "h1" | "h2" | "h3" | "div"
}) {
  return (
    <div data-slot="panel-header" className={cn("flex flex-col gap-1 px-5 pt-5", className)} {...props}>
      {eyebrow ? <p className="text-label text-muted-foreground">{eyebrow}</p> : null}
      {title ? <Title className="text-title">{title}</Title> : null}
      {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      {children}
    </div>
  )
}

function PanelBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="panel-body" className={cn("px-5 py-4", className)} {...props} />
}

function PanelFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="panel-footer"
      className={cn("flex items-center gap-3 border-t border-border px-5 py-4", className)}
      {...props}
    />
  )
}

export { Panel, PanelHeader, PanelBody, PanelFooter }
```

- [ ] **Step 5: Card → Panel in the three auth files.** Read each file first. Map: `Card` → `Panel`; `CardHeader` + `CardTitle` + `CardDescription` → one `PanelHeader` with `title`/`description` props, `titleAs` set to the element level the page needs: if the old `CardTitle` was the page's only heading for that screen, use `titleAs="h1"`; check `e2e/auth.spec.ts` and the auth unit tests for `getByRole("heading", …)` and keep exactly the level they expect (if none asserts a level, use `h1`). `CardAction` content goes in `PanelHeader` children. `CardContent` → `PanelBody`; `CardFooter` → `PanelFooter` (keep its `className` placement classes, e.g. `flex-col`). Leave the inner `text-sm` classes for Task 7 (these files stay in `PENDING`).

- [ ] **Step 6: Shared textarea box**
  - `placeholder-editor.tsx`: delete the local `BOX` constant; `import { TEXTAREA_BOX } from "@/components/ui/textarea"`; mirror keeps `${TEXTAREA_BOX} pointer-events-none absolute inset-0 overflow-hidden border-transparent text-transparent`; the textarea becomes `<Textarea … className="relative bg-transparent" />` (it must stay transparent so the mirror shows through). Keep `bg-surface` on the `relative` wrapper div instead of `bg-background`.
  - `generate-form.tsx`, `writing-settings.tsx`: raw `<textarea className="…">` → `<Textarea …>` keeping every other prop; drop the old styling classes, keep placement classes only.
  - Run `src/components/thread/placeholder-editor.test.tsx` and `send-controls.test.tsx` — they must pass unchanged.

- [ ] **Step 7: Verify** — focused tests, full suite, typecheck, lint, then `pnpm --filter @replywise/web build` (first build of the branch; checks the CSS compiles). Expected: all pass.

- [ ] **Step 8: Commit**

```bash
git add -A apps/web/src
git commit -m "feat(web): Input, shared Textarea and Panel (Card replaced)"
```

---

### Task 5: Patterns

**Files:**
- Create in `apps/web/src/components/patterns/`: `eyebrow.tsx`, `field-error.tsx`, `form-field.tsx`, `section-header.tsx`, `notice.tsx`, `page-header.tsx`, `empty-state.tsx`, and `patterns.test.tsx`
- Modify: `apps/web/src/lib/style-guard.test.ts` (drop the `existsSync` guard from Task 2)

**Interfaces (Produces):**
- `Eyebrow({ as?: "p" | "span" | "h2" | "h3"; className?; children })`
- `FieldError({ id?: string; children })` — renders nothing when `children` is empty/null; otherwise `<p role="alert" id={id} className="text-body text-danger">`.
- `FormField({ id: string; label: ReactNode; help?: ReactNode; error?: ReactNode; children: (describedBy: string | undefined) => ReactNode })` — renders `<Label htmlFor={id}>`, calls `children(describedBy)` where `describedBy` is the space-joined ids `${id}-help` / `${id}-error` that are present, then help (`text-meta text-muted-foreground`, id `${id}-help`) and `FieldError` (id `${id}-error`).
- `SectionHeader({ id?: string; title: ReactNode; description?: ReactNode; as?: "h2" | "h3"; action?: ReactNode })` — heading (`text-heading`, default `h2`, `id` on the heading for `aria-labelledby`), description, optional right-aligned action.
- `Notice({ tone?: "info" | "warning" | "danger"; icon?: LucideIcon; className?; children })` — `role="alert"` for `danger`, `role="status"` otherwise; default icon `Info`/`TriangleAlert`/`CircleAlert` by tone.
- `PageHeader({ title: ReactNode; eyebrow?: ReactNode; actions?: ReactNode; back?: ReactNode })` — `<h1 className="text-title">`.
- `EmptyState({ title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: LucideIcon; headingAs?: "h1" | "h2" | "h3"; framed?: boolean })` — title in `text-display` when `framed`, `text-title` otherwise (the dense list area must not shout); `framed` adds the dashed receipt frame.

- [ ] **Step 1: Failing tests** `patterns.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { CircleCheck } from "lucide-react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./empty-state";
import { Eyebrow } from "./eyebrow";
import { FieldError } from "./field-error";
import { FormField } from "./form-field";
import { Notice } from "./notice";
import { PageHeader } from "./page-header";
import { SectionHeader } from "./section-header";

describe("patterns", () => {
  it("Eyebrow is a mono label", () => {
    render(<Eyebrow>Summary</Eyebrow>);
    expect(screen.getByText("Summary").className).toContain("text-label");
  });

  it("FieldError renders an alert only when there is a message", () => {
    const { rerender } = render(<FieldError>{null}</FieldError>);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<FieldError id="e">Wrong password</FieldError>);
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong password");
    expect(screen.getByRole("alert")).toHaveAttribute("id", "e");
  });

  it("FormField wires label, help and error to the control", () => {
    render(
      <FormField id="email" label="Email" help="We never share it" error="Required">
        {(describedBy) => <input id="email" aria-describedby={describedBy} />}
      </FormField>,
    );
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-describedby", "email-help email-error");
    expect(screen.getByText("We never share it")).toHaveAttribute("id", "email-help");
    expect(screen.getByRole("alert")).toHaveAttribute("id", "email-error");
  });

  it("FormField omits describedBy when there is no help or error", () => {
    render(<FormField id="n" label="Name">{(d) => <input id="n" aria-describedby={d} />}</FormField>);
    expect(screen.getByLabelText("Name")).not.toHaveAttribute("aria-describedby");
  });

  it("SectionHeader renders a level-2 heading by default with its id", () => {
    render(<SectionHeader id="ai-key-heading" title="API key" description="Stored encrypted" />);
    expect(screen.getByRole("heading", { level: 2, name: "API key" })).toHaveAttribute("id", "ai-key-heading");
  });

  it("Notice uses status for info/warning and alert for danger", () => {
    const { rerender } = render(<Notice>Heads up</Notice>);
    expect(screen.getByRole("status")).toHaveTextContent("Heads up");
    rerender(<Notice tone="danger">Broken</Notice>);
    expect(screen.getByRole("alert")).toHaveTextContent("Broken");
    rerender(<Notice tone="info" icon={CircleCheck}>Saved</Notice>);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("PageHeader renders the page h1", () => {
    render(<PageHeader title="Settings" actions={<button type="button">Do</button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Do" })).toBeInTheDocument();
  });

  it("EmptyState keeps the requested heading level", () => {
    render(<EmptyState headingAs="h1" title="No mailboxes connected" description="Connect one" />);
    expect(screen.getByRole("heading", { level: 1, name: "No mailboxes connected" })).toBeInTheDocument();
  });

  it("EmptyState framed uses the display style and a dashed frame", () => {
    render(<EmptyState framed title="All caught up" />);
    const heading = screen.getByRole("heading", { name: "All caught up" });
    expect(heading.className).toContain("text-display");
    expect(heading.closest("[data-framed]")?.className).toContain("border-dashed");
  });
});
```

Run `pnpm --filter @replywise/web exec vitest run src/components/patterns` — Expected: FAIL.

- [ ] **Step 2: Implement** (each file below, exactly)

`eyebrow.tsx`:

```tsx
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Mono uppercase section label ("SUMMARY", "WHY"). */
export function Eyebrow({
  as: Tag = "p",
  className,
  children,
}: {
  as?: "p" | "span" | "h2" | "h3";
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cn("text-label text-muted-foreground", className)}>{children}</Tag>;
}
```

`field-error.tsx`:

```tsx
import type { ReactNode } from "react";

/** A form or action error message; renders nothing without a message. */
export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  if (children === null || children === undefined || children === false || children === "") return null;
  return (
    <p role="alert" id={id} className="text-body text-danger">
      {children}
    </p>
  );
}
```

`form-field.tsx`:

```tsx
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { FieldError } from "./field-error";

/** Label + control + help + error, with aria-describedby wired (spec M10 §2.2). */
export function FormField({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  children: (describedBy: string | undefined) => ReactNode;
}) {
  const ids = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(ids.length > 0 ? ids.join(" ") : undefined)}
      {help ? (
        <p id={`${id}-help`} className="text-meta text-muted-foreground">
          {help}
        </p>
      ) : null}
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}
```

`section-header.tsx`:

```tsx
import type { ReactNode } from "react";

/** Heading + description (+ action) that opens a settings-style section. */
export function SectionHeader({
  id,
  title,
  description,
  as: Heading = "h2",
  action,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  as?: "h2" | "h3";
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <Heading id={id} className="text-heading">
          {title}
        </Heading>
        {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
```

`notice.tsx`:

```tsx
import { CircleAlert, Info, type LucideIcon, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONE = {
  info: { icon: Info, className: "border-border bg-surface text-foreground" },
  warning: { icon: TriangleAlert, className: "border-accent/40 bg-surface text-foreground" },
  danger: { icon: CircleAlert, className: "border-danger/40 bg-surface text-danger" },
} as const;

/** An inline message box: banners, limits, flashes (spec M10 §2.2). */
export function Notice({
  tone = "info",
  icon,
  className,
  children,
}: {
  tone?: keyof typeof TONE;
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}) {
  const Icon = icon ?? TONE[tone].icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-body", TONE[tone].className, className)}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "warning" && "text-accent")} aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
```

`page-header.tsx`:

```tsx
import type { ReactNode } from "react";
import { Eyebrow } from "./eyebrow";

/** The page's h1 with optional eyebrow, back link and actions. */
export function PageHeader({
  title,
  eyebrow,
  actions,
  back,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3">
      {back}
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <h1 className="text-title">{title}</h1>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
```

`empty-state.tsx`:

```tsx
import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Empty lists, empty pane, not-found (spec M10 §2.2). `framed` = receipt-style dashed frame. */
export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
  headingAs: Heading = "h2",
  framed = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
  headingAs?: "h1" | "h2" | "h3";
  framed?: boolean;
}) {
  return (
    <div
      data-framed={framed ? "" : undefined}
      className={cn(
        "mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-24 text-center",
        framed && "my-12 rounded-lg border border-dashed border-border py-16",
      )}
    >
      <Icon className="size-5 text-muted-foreground" aria-hidden />
      <Heading className={framed ? "text-display" : "text-title"}>{title}</Heading>
      {description ? <p className="text-meta text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
```

- [ ] **Step 3:** Remove the `existsSync` early return from the guard's third test.

- [ ] **Step 4: Verify** — patterns tests, guard, full suite, typecheck, lint. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/patterns apps/web/src/lib/style-guard.test.ts
git commit -m "feat(web): design-system patterns (Eyebrow, FieldError, FormField, SectionHeader, Notice, PageHeader, EmptyState)"
```

---

### Task 6: ListRow and the thread list

**Files:**
- Create: `apps/web/src/components/patterns/list-row.tsx`, `apps/web/src/components/patterns/list-row.test.tsx`
- Modify: `apps/web/src/components/inbox/thread-row-link.tsx`, `apps/web/src/components/inbox/thread-list.tsx`, `apps/web/src/app/(app)/search/page.tsx` (its Replywise result rows, if they render their own row markup), `apps/web/src/lib/style-guard.test.ts` (remove migrated files from `PENDING`)

**Interfaces:**
- Consumes: `Chip` (Task 3), `cn` (Task 1).
- Produces: `ListRow({ open: boolean; unread: boolean; sender: ReactNode; subject: ReactNode; count?: number; time: ReactNode; snippet?: ReactNode; reason?: ReactNode; chips?: ReactNode })` — content only (the link/`aria-current` stays in `ThreadRowLink`). It reads `open` to pick colors: open → `text-primary-foreground` and secondary lines `text-primary-foreground/70`, unread dot `bg-primary-foreground`; otherwise foreground / `text-muted-foreground`, unread dot `bg-accent`. Keeps `role="img" aria-label="Unread"` on the dot and the `<span className="sr-only">Why: </span>` prefix on `reason`.
- `ThreadRowLink` adds `open` styling: `bg-primary` when active (replaces `bg-muted`), keeps `hover:bg-hover` when not active. It passes `active` to its children via a render prop: change `children: ReactNode` to `children: (open: boolean) => ReactNode`.

- [ ] **Step 1: Failing test** `list-row.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ListRow } from "./list-row";

const base = { sender: "Júlia", subject: "Project update", time: "20:15", snippet: "Hi team" };

describe("ListRow", () => {
  it("shows the unread dot with an accessible name", () => {
    render(<ListRow open={false} unread {...base} />);
    expect(screen.getByRole("img", { name: "Unread" }).className).toContain("bg-accent");
  });
  it("inverts colors when open", () => {
    render(<ListRow open unread {...base} reason="Asks for a reply" />);
    expect(screen.getByRole("img", { name: "Unread" }).className).toContain("bg-primary-foreground");
    expect(screen.getByText("Hi team").className).toContain("text-primary-foreground/70");
  });
  it("prefixes the reason for screen readers and shows the count", () => {
    render(<ListRow open={false} unread={false} {...base} count={3} reason="Asks for a reply" />);
    expect(screen.getByText("Why:", { exact: false })).toHaveClass("sr-only");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Unread" })).toBeNull();
  });
});
```

Run — Expected: FAIL.

- [ ] **Step 2: `list-row.tsx`**

```tsx
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Content of a thread row (spec M10 §2.2): default, unread, open (inverted) states. */
export function ListRow({
  open,
  unread,
  sender,
  subject,
  count,
  time,
  snippet,
  reason,
  chips,
}: {
  open: boolean;
  unread: boolean;
  sender: ReactNode;
  subject: ReactNode;
  count?: number;
  time: ReactNode;
  snippet?: ReactNode;
  reason?: ReactNode;
  chips?: ReactNode;
}) {
  const secondary = open ? "text-primary-foreground/70" : "text-muted-foreground";
  return (
    <>
      <div className="flex items-baseline gap-3">
        {unread ? (
          <span
            role="img"
            aria-label="Unread"
            className={cn("size-2 shrink-0 rounded-full", open ? "bg-primary-foreground" : "bg-accent")}
          />
        ) : null}
        <span className={cn("min-w-0 flex-1 truncate text-body", unread && "font-medium")}>{sender}</span>
        {chips}
        <span className={cn("shrink-0 text-label", secondary)}>{time}</span>
      </div>
      <p className={cn("truncate text-body", unread && "font-medium")}>
        {subject}
        {count && count > 1 ? <span className={cn("ml-1.5 text-label", secondary)}>{count}</span> : null}
      </p>
      {snippet ? <p className={cn("truncate text-meta", secondary)}>{snippet}</p> : null}
      {reason ? (
        <p className={cn("truncate text-meta", secondary)}>
          <span className="sr-only">Why: </span>
          {reason}
        </p>
      ) : null}
    </>
  );
}
```

Note: the "3" count test needs `count > 1`; it is 3. `time` is passed already rendered (`<LocalTime …/>` without its own size/color classes — move those classes into ListRow as above).

- [ ] **Step 3: `ThreadRowLink`** — `children: (open: boolean) => ReactNode`; className: `cn(className, active ? "bg-primary text-primary-foreground" : "hover:bg-hover")`; render `{children(active)}`. Update `thread-row-link.test.tsx` callers to the render-prop form (only change needed in that test).

- [ ] **Step 4: `thread-list.tsx` rows** — inside `ThreadRowLink`, render:

```tsx
{(open) => (
  <ListRow
    open={open}
    unread={thread.isUnread}
    sender={formatParticipants(thread.participants, ownEmails)}
    subject={thread.subject || "(no subject)"}
    count={thread.messageCount}
    time={
      <LocalTime
        iso={thread.lastMessageAt.toISOString()}
        serverText={formatThreadTime(thread.lastMessageAt, now)}
      />
    }
    snippet={thread.snippet}
    reason={thread.reasons?.[0]}
    chips={
      <>
        {thread.category ? <CategoryBadge category={thread.category} /> : null}
        {"location" in thread ? <Chip variant="outline">{LOCATION_TEXT[thread.location]}</Chip> : null}
      </>
    }
  />
)}
```

Keep the link's layout/focus classes (`flex min-w-0 flex-1 flex-col gap-0.5 py-3 pr-4 … focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset`), drop `transition-colors hover:bg-muted/50` (now in `ThreadRowLink`). If `LocalTime` requires `className`, pass none or make it optional (read the component first). Migrate the rest of `thread-list.tsx` with the mapping table (empty states → `EmptyState` with the same heading level and copy — `EmptyInbox` used `h1`, keep `headingAs="h1"` wherever `EmptyInbox` was used).

- [ ] **Step 5: `search/page.tsx`** — if it renders `ThreadRows`/`ThreadRowLink`, adapt to the render prop. Migrate its remaining classes with the mapping table; its empty state → `EmptyState` (same heading level/copy).

- [ ] **Step 6:** Remove from `PENDING` every file that now has zero violations (the guard's second test tells you which). Expected after this task: `components/inbox/thread-list.tsx` and `app/(app)/search/page.tsx` removed.

- [ ] **Step 7: Verify** — list-row, thread-row-link, thread-list-related tests, guard, full suite, typecheck, lint. Existing tests asserting `bg-muted` on the active row may be updated to `bg-primary` (the only allowed assertion change).

- [ ] **Step 8: Commit**

```bash
git add -A apps/web/src
git commit -m "feat(web): ListRow pattern; thread list rows invert when open"
```

---

### Task 7: Migrate shell, navigation and auth

**Files (all in `apps/web/src`):** `components/app-shell/app-shell.tsx`, `nav-links.tsx`, `sidebar-content.tsx`, `user-menu.tsx`, `app/(auth)/layout.tsx`, `components/auth/auth-gates.tsx`, `sign-in-form.tsx`, `sign-up-form.tsx`, `lib/style-guard.test.ts`

**Interfaces:** Consumes Tasks 1–5 (`Panel*`, `FormField`, `FieldError`, `Eyebrow`, text styles, roles).

- [ ] **Step 1: Read each file, then migrate with the mapping table.** Specific decisions:
  - Brand mark ("R" square + "Replywise") in `sidebar-content.tsx` and `app/(auth)/layout.tsx`: the wordmark becomes `text-heading`; the "R" square `bg-primary text-primary-foreground text-label`.
  - Nav (`nav-links.tsx`): item text `text-body`; active item `bg-hover text-foreground` with a 2px `bg-accent` left indicator (`relative before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent` only when active); counts `text-label text-muted-foreground tabular-nums`. Keep `aria-current` logic and the sr-only count text untouched.
  - Auth layout: page background `bg-background` (drop `bg-muted/40`). The auth `Panel` becomes the receipt style: add `border-dashed` to the `Panel` via `className` is NOT allowed (className is placement only) — instead give `Panel` nothing extra and put the receipt frame on the layout wrapper: `<div className="w-full max-w-sm rounded-lg border border-dashed border-border p-2">` around `{children}`.
  - Sign-in/up titles: `PanelHeader` `title` stays as set in Task 4; add `eyebrow="Replywise"`. Form fields → `FormField` (keep ids, names, `autoComplete`, `required` and every label text). Error `<p role="alert" className="text-sm text-destructive">` → `<FieldError>`. Footer helper sentence → `text-meta text-muted-foreground`; its link `text-foreground underline-offset-4 hover:underline` (no size class).
  - `auth-gates.tsx`: same mapping.
  - `user-menu.tsx`: name `text-body`, email/secondary `text-meta text-muted-foreground`.
- [ ] **Step 2:** Remove the migrated files from `PENDING` (guard's second test lists them).
- [ ] **Step 3: Verify** — `src/components/app-shell`, `src/components/auth` tests, guard, full suite, typecheck, lint. All existing assertions must pass unchanged.
- [ ] **Step 4: Commit** — `git commit -m "refactor(web): shell, navigation and auth on the design system"`

---

### Task 8: Migrate inbox, pane, search and trash

**Files (all in `apps/web/src`):** `components/inbox/ai-status-banner.tsx`, `empty-inbox.tsx` (delete), `other-tabs.tsx`, `pane-back-link.tsx`, `thread-pane.tsx`, `components/search/gmail-search.tsx`, `components/trash/delete-thread-button.tsx`, `thread-selection.tsx`, `trash-toast.tsx`, every importer of `EmptyInbox`, `lib/style-guard.test.ts`

- [ ] **Step 1: Read each file, then migrate.** Specific decisions:
  - `EmptyInbox` → `EmptyState` at every call site (`grep -rn EmptyInbox apps/web/src`), `headingAs="h1"` (EmptyInbox rendered `h1`), same `title`/`description`/`action`. The "No mailboxes connected" and "You're all caught up"-style empty states use `framed` (spec: receipt style for empty states). Delete `empty-inbox.tsx`.
  - `thread-pane.tsx`: `EmptyPane` → `EmptyState` with `icon={Mail}` (lucide), title "Select an email to read", `headingAs="h2"`; not-found → `EmptyState` title "This email could not be found", `headingAs="h2"`. Copy must stay identical (e2e asserts it).
  - `ai-status-banner.tsx` → `<Notice tone="warning" className="mx-4 mt-4 sm:mx-6">` keeping `role="status"` semantics (Notice gives `status` for warning), same text and link (`font-medium underline underline-offset-4`).
  - `other-tabs.tsx`: tab text `text-label`; active tab `text-foreground` with a 2px `bg-accent` underline; inactive `text-muted-foreground hover:text-foreground`. Keep roles/`aria-current`/`aria-selected` as they are.
  - `pane-back-link.tsx`: `text-label text-muted-foreground hover:text-foreground`.
  - `thread-selection.tsx` toolbar: labels `text-label`, cap note `text-meta text-muted-foreground`.
  - `trash-toast.tsx`: toast box `bg-primary text-primary-foreground shadow-overlay rounded-md`, message `text-body`, Undo button `Button variant="ghost" size="sm"` with `className="text-primary-foreground hover:bg-primary-foreground/10"` — this is the one allowed color className on a component (toast sits on the inverted surface); add a comment saying so.
  - `gmail-search.tsx`, `delete-thread-button.tsx`: mapping table.
- [ ] **Step 2:** Remove migrated files from `PENDING`.
- [ ] **Step 3: Verify** — `src/components/inbox`, `src/components/trash`, `src/components/search` tests, guard, full suite, typecheck, lint. Unit tests that asserted `EmptyInbox`/`EmptyPane` text keep passing because copy and heading levels are unchanged.
- [ ] **Step 4: Commit** — `git commit -m "refactor(web): inbox, reading pane, search and trash on the design system"`

---

### Task 9: Migrate thread view and composer

**Files (all in `apps/web/src`):** `components/thread/thread-view.tsx`, `summary-panel.tsx`, `insight-panel.tsx`, `send-controls.tsx`, `send-countdown.tsx`, `reply-composer.tsx`, `generate-form.tsx`, `placeholder-editor.tsx`, `ai-limit-alert.tsx`, `lib/style-guard.test.ts`

- [ ] **Step 1: Read each file, then migrate.** Specific decisions:
  - `thread-view.tsx`: subject heading (`h1` page / `h2` pane) → `text-title` (keep the element choice logic); "← All mail" → `text-label text-muted-foreground hover:text-foreground`; message header sender `text-heading`, recipients/time `text-meta text-muted-foreground`; message cards → `Panel` (no header) or a `border border-border rounded-lg bg-surface` wrapper — use `Panel`.
  - `summary-panel.tsx` / `insight-panel.tsx`: section title "Summary" (`h2`) → `<Eyebrow as="h2">Summary</Eyebrow>` (same text, same level); "Out of date" → `Chip variant="outline"`; body `text-body`; bullets `text-body`; wrappers → `Panel` + `PanelBody`.
  - `reply-composer.tsx`: "Reply" `h2` → `<Eyebrow as="h2">Reply</Eyebrow>`; the sr-only `<label htmlFor="draft-body-…">Reply draft</label>` stays exactly; helper/status lines `text-meta text-muted-foreground`; errors with `role="alert"` → `FieldError`.
  - `placeholder-editor.tsx`: `<mark className="… bg-amber-200 … dark:bg-amber-500/40">` → `bg-highlight text-transparent rounded-sm`; hint `text-meta`, its amber text → `text-accent-foreground`. Do not change `TEXTAREA_BOX` usage from Task 4.
  - `send-controls.tsx`: hint "Fill in … before sending" `text-meta text-accent-foreground` (replaces `text-amber-700 dark:text-amber-400`); dialog text `text-body`.
  - `send-countdown.tsx`: countdown `text-label tabular-nums`.
  - `ai-limit-alert.tsx` → `<Notice tone="danger">{AI_RATE_LIMITED_MESSAGE}</Notice>` (Notice gives `role="alert"`, as before).
  - `generate-form.tsx`: remaining text → mapping table.
- [ ] **Step 2:** Remove migrated files from `PENDING`.
- [ ] **Step 3: Verify** — `src/components/thread` tests (placeholder-editor, send-controls, pending-refresher, thread-pane …), guard, full suite, typecheck, lint, build.
- [ ] **Step 4: Commit** — `git commit -m "refactor(web): thread view and reply composer on the design system"`

---

### Task 10: Migrate Settings and Mailboxes

**Files (all in `apps/web/src`):** `app/(app)/settings/page.tsx`, `settings/ai/page.tsx`, `settings/mailboxes/page.tsx`, `components/settings/ai-settings.tsx`, `writing-settings.tsx`, `components/mailboxes/mailbox-list.tsx`, `flash.tsx`, `connect-buttons.tsx`, `lib/style-guard.test.ts`

- [ ] **Step 1: Read each file, then migrate.** Specific decisions:
  - Each page's `<h1 className="… text-xl font-semibold …">` → `PageHeader` (`title` same text; on AI/Mailboxes pages the "← Settings" back link goes in `back`, styled `text-label text-muted-foreground hover:text-foreground`).
  - Settings index: each `<section className="mt-… flex … border-t border-border pt-6 …">` keeps its `<section>` and spacing/border classes; inside, the `h2` + description + action become `<SectionHeader title=… description=… action=…/>`; "Manage mailboxes →" / "Manage AI →" links `text-label text-foreground underline-offset-4 hover:underline`.
  - **Add the footer link (spec §3.1):** at the end of the Settings index page, `<p className="mt-12 border-t border-border pt-6"><Link href="/design-system" className="text-label text-muted-foreground hover:text-foreground">Design system</Link></p>`.
  - `ai-settings.tsx` / `writing-settings.tsx`: `<h2 id="ai-…-heading" className="text-sm font-medium">` → `<SectionHeader id="ai-…-heading" …>` (keep each id — `aria-labelledby` points at them); inputs → `FormField` where there is a label+control+help/error group; errors → `FieldError`; usage numbers `text-label tabular-nums`.
  - `mailbox-list.tsx`: email `text-heading`, provider/meta `text-meta text-muted-foreground`.
  - `flash.tsx` → `Notice`: `error` → `tone="danger"`; `success` → `tone="info" icon={CircleCheck}`; `info` → `tone="info"`. Keep `className="mt-6"` placement.
  - `connect-buttons.tsx`: mapping table.
- [ ] **Step 2:** Remove migrated files from `PENDING`. After this task `PENDING` must be empty — if not, migrate the leftovers here.
- [ ] **Step 3: Verify** — `src/components/settings`, `src/components/mailboxes` tests, guard, full suite, typecheck, lint.
- [ ] **Step 4: Commit** — `git commit -m "refactor(web): settings and mailboxes on the design system; link to the design-system page"`

---

### Task 11: `/design-system` page, DESIGN.md, e2e smoke, cleanup

**Files:**
- Create: `apps/web/src/app/(app)/design-system/page.tsx`, `apps/web/src/components/design-system/token-swatch.tsx`, `apps/web/src/components/design-system/theme-columns.tsx`, `apps/web/src/components/design-system/showcase.tsx`, `apps/web/src/components/design-system/token-swatch.test.tsx`, `apps/web/DESIGN.md`, `apps/web/e2e/design-system.spec.ts`
- Modify: `apps/web/src/lib/style-guard.test.ts` (delete `PENDING` and its test), `apps/web/playwright.config.ts` (mobile project also matches `design-system`)

**Interfaces:**
- Consumes: `PRIMITIVES`, `ROLES`, `TEXT_STYLES`, `contrastRatio`, every base component and pattern.
- Produces: `TokenSwatch({ name: string; against?: string })` (client: reads `getComputedStyle(el).getPropertyValue("--" + name)` and shows name, value and, when `against` is given, the contrast ratio); `ThemeColumns({ children })` (renders children twice, inside `<div className="light bg-background text-foreground">` and `<div className="dark bg-background text-foreground">`, side by side from `lg`, stacked below); `Showcase` (server component that renders every component/pattern state).

- [ ] **Step 1: Failing test** `token-swatch.test.tsx`

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TokenSwatch } from "./token-swatch";

describe("TokenSwatch", () => {
  it("shows the live value of the CSS variable and its contrast", async () => {
    document.documentElement.style.setProperty("--paper-100", "#f1eee7");
    document.documentElement.style.setProperty("--ink-900", "#232323");
    render(<TokenSwatch name="ink-900" against="paper-100" />);
    expect(await screen.findByText("#232323")).toBeInTheDocument();
    expect(await screen.findByText("13.56:1")).toBeInTheDocument();
    expect(screen.getByText("--ink-900")).toBeInTheDocument();
  });
});
```

Run — Expected: FAIL.

- [ ] **Step 2: `token-swatch.tsx`**

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { contrastRatio } from "@/lib/contrast";

/** One token: color chip, name, live value (read from CSS), optional contrast vs another token. */
export function TokenSwatch({ name, against }: { name: string; against?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  const [ratio, setRatio] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const style = getComputedStyle(ref.current);
    const own = style.getPropertyValue(`--${name}`).trim();
    setValue(own);
    const other = against ? style.getPropertyValue(`--${against}`).trim() : "";
    setRatio(/^#[0-9a-f]{6}$/i.test(own) && /^#[0-9a-f]{6}$/i.test(other) ? contrastRatio(own, other) : null);
  }, [name, against]);
  return (
    <div ref={ref} className="flex items-center gap-3">
      <span className="size-8 shrink-0 rounded-md border border-border" style={{ background: `var(--${name})` }} />
      <div className="flex min-w-0 flex-col">
        <span className="text-label">{`--${name}`}</span>
        <span className="text-meta text-muted-foreground">{value}</span>
      </div>
      {ratio !== null ? (
        <span className="ml-auto text-label text-muted-foreground">{`${ratio.toFixed(2)}:1`}</span>
      ) : null}
    </div>
  );
}
```

Computed custom properties have `var()` already substituted (browsers and jsdom alike — verified while planning), so a role reads as its primitive's hex value, and inside a `.dark` column it reads the dark value.

- [ ] **Step 3: `theme-columns.tsx`**

```tsx
import type { ReactNode } from "react";

/** Renders the same content in light and dark, side by side from lg (spec M10 §3.1). */
export function ThemeColumns({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(["light", "dark"] as const).map((theme) => (
        <section
          key={theme}
          aria-label={theme === "light" ? "Light theme" : "Dark theme"}
          className={`${theme} flex flex-col gap-6 rounded-lg border border-border bg-background p-5 text-foreground`}
        >
          {children}
        </section>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: `showcase.tsx` and `page.tsx`.** `page.tsx` (server component, `export const metadata = { title: "Design system" }`) renders `PageHeader eyebrow="Replywise" title="Design system"` and three `<section>`s whose `h2` (`text-heading`) are exactly **"Foundations"**, **"Components"**, **"Patterns"**, each followed by `<ThemeColumns>`:
  - Foundations: a grid of `TokenSwatch` for every `PRIMITIVES` name; every `ROLES` name with `against="background"` (and `primary-foreground` against `primary`); one line per `TEXT_STYLES` entry rendered as `<p className={`text-${style}`}>{style} — The quick brown fox</p>` (write the six class names out literally — Tailwind only generates classes it finds as complete strings); radius samples (`rounded-sm`…`rounded-xl` boxes).
  - Components: `Button` × 4 variants × sizes `sm`/`md`, plus `disabled`; `Chip` × 4; `Input` (empty, with placeholder, `aria-invalid`, disabled); `Textarea`; `Panel` with header/body/footer.
  - Patterns: `Eyebrow`; `FormField` with help and with error; `SectionHeader` with action; `Notice` × 3 tones; `PageHeader` (rendered with `title` inside a `div` — note it renders an `h1`; to keep one h1 per page, render the sample via a `PageHeaderSample` that copies the markup with a `div` instead of `h1`, or skip `PageHeader` in the showcase and mention it in DESIGN.md — choose the latter); `EmptyState` plain and `framed` with `headingAs="h3"`; `ListRow` in four states inside `<ul className="divide-y divide-border">` wrappers: default, unread, open (`bg-primary text-primary-foreground` wrapper), unread+open.
  `Showcase` holds the Components and Patterns markup so `page.tsx` stays short.

- [ ] **Step 5: `apps/web/DESIGN.md`** — write these sections (concise, English):
  1. *Layers* — primitives → roles → text styles → components → patterns; where each lives.
  2. *Rules* — the Global Constraints bullets about roles, text styles, `className` placement-only, no palette/arbitrary colors, no `dark:` color variants, `cn` from `@/lib/utils`; the style guard enforces them; `ALLOWED` exceptions need a reason.
  3. *Text styles* — table of the six with spec and use; helper text = `text-meta text-muted-foreground`; short metadata (times, counts, status) = `text-label`.
  4. *Color use* — orange only for new/active/focus (unread dot, active nav indicator, focus ring, Urgent chip, warning notice icon), never decorative; `danger` only for errors and destructive actions; `highlight` only for draft placeholders.
  5. *Components and patterns* — one line each with its variants and when to use it; `PageHeader` is not on the showcase page (one h1 per page).
  6. *Change recipes* — accent color (`--orange-*` in globals.css), paper/ink tones, a text style (`@utility` block), corner radius (`--radius`), every button (`components/ui/button.tsx` variants), dark mode (the `/* roles: dark */` block); after any color change run the contrast test.
  7. *Adding a pattern* — extract when a structure repeats 3+ times; put it in `components/patterns`, add a test and a showcase entry.

- [ ] **Step 6: Cleanup** — delete the `PENDING` set and the "PENDING lists only files that still need migrating" test from the guard (the first test now runs on every screen). Delete any component no longer imported (`grep` each file in `components/ui` and `components/patterns` for importers). Confirm `grep -rn "components/ui/badge\|components/ui/card\|EmptyInbox" apps/web/src` prints nothing.

- [ ] **Step 7: e2e smoke** `apps/web/e2e/design-system.spec.ts`

```ts
import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

test("the design-system page shows foundations, components and patterns", async ({ page }) => {
  await signUp(page, { name: "Design Viewer" });
  await page.goto("/design-system");
  await expect(page.getByRole("heading", { level: 1, name: "Design system" })).toBeVisible();
  for (const name of ["Foundations", "Components", "Patterns"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Dark theme" }).first()).toBeVisible();
});

test("settings links to the design-system page", async ({ page }) => {
  await signUp(page, { name: "Settings Viewer" });
  await page.goto("/settings");
  await page.getByRole("link", { name: "Design system" }).click();
  await expect(page).toHaveURL(/\/design-system$/);
});
```

In `playwright.config.ts`, change the mobile project's `testMatch` from `/(responsive|reading-pane)\.spec\.ts/` to `/(responsive|reading-pane|design-system)\.spec\.ts/`. Check `helpers.ts` exports `signUp` with that signature (it is used the same way in `responsive.spec.ts`).

- [ ] **Step 8: Verify** — token-swatch test, guard, contrast test, full suite, typecheck, lint, build. Then a visual check: start the production build locally is not possible without `.env`; instead run the swatch/page tests and report that the visual check happens in the user's real test.

- [ ] **Step 9: Commit**

```bash
git add -A apps/web
git commit -m "feat(web): live /design-system page, DESIGN.md and e2e smoke; guard now covers every screen"
```

---

## Self-review notes

- Spec coverage: §1.1–1.4 → Task 1; §2.1 → Tasks 3–4; §2.2 → Tasks 5–6; §2.3 → Global Constraints + guard; §3.1 → Tasks 10 (link) and 11; §3.2 → Task 11; §4.1 order → Tasks 1–11; §4.2 guard/contrast → Tasks 1–2, 11; §4.3 tests → each task + Task 11 e2e; §5 rebase note → executor checks `git log origin/main` before Task 6 and rebases if `fix/m9-pane-overflow` has merged.
- Deviations are listed under "Plan-level rulings".
